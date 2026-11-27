import Alpine from 'alpinejs';
import type { WorkerRequestMessage, WorkerResponseMessage } from './types/worker-messages';

import 'bootstrap';
import 'bootstrap/dist/css/bootstrap.min.css';
import "./index.css";

const MAX_FILE_BLOB_SIZE=1900*1024*1024; //Just under 2GB, max ArrayBufferSize

// Web Worker for video processing
const worker = new Worker(new URL('./worker.ts', import.meta.url));

// Canvas and video elements
let upscaled_canvas: HTMLCanvasElement;
let original_canvas: HTMLCanvasElement;
let video: HTMLVideoElement;

// Network selection
type NetworkSize = 'small' | 'medium' | 'large';
type ModelType = 'sharpen' | 'detail';

let size: NetworkSize = 'large';
let modelType: ModelType = 'detail';
let outputHeight = 1440;
let compareHeight = 460;
let compareWidth = 0;

// Video data
let download_name: string;
let inputFileHandle: FileSystemFileHandle;

// Sharpen uses the fast Real-Life CNN; Detail uses GAN weights, with full Real-ESRGAN at Max.
const sharpenWeights: Record<NetworkSize, any> = {
    small: require('./weights/cnn-2x-s-rl.json'),
    medium: require('./weights/cnn-2x-m-rl.json'),
    large: require('./weights/cnn-2x-l-rl.json'),
};

const sharpenNetworks: Record<NetworkSize, string> = {
    'small': "anime4k/cnn-2x-s",
    'medium': "anime4k/cnn-2x-m",
    'large': "anime4k/cnn-2x-l",
};

const detailNetworks: Record<NetworkSize, { name: string; weightsUrl: string }> = {
    'small': {
        name: 'websr/gan-s',
        weightsUrl: './weights/websr/gan-s.bin',
    },
    'medium': {
        name: 'websr/gan-m',
        weightsUrl: './weights/websr/gan-m.bin',
    },
    'large': {
        name: 'realesrgan/x4v3',
        weightsUrl: './weights/realesrgan/x4v3.bin',
    },
};

function getSelectedNetwork(): { name: string; weights?: any; weightsUrl?: string } {
    return modelType === 'detail'
        ? detailNetworks[size]
        : { name: sharpenNetworks[size], weights: sharpenWeights[size] };
}

function updateModelHint(): void {
    Alpine.store('modelHint', modelType === 'detail'
        ? size === 'large'
            ? 'Full Real-ESRGAN detail model · strongest local detail pass, much slower'
            : 'GAN detail model · calibrated to this video before export'
        : 'Fast sharpening model · tuned for compressed or slightly soft video');
}

// Declare global window functions for Alpine to call and File System Access API
declare global {
    interface Window {
        chooseFile: (e?: Event) => Promise<void>;
        initRecording: () => Promise<void>;
        fullScreenPreview: (e?: Event) => Promise<void>;
        switchNetworkSize: (el: HTMLInputElement) => Promise<void>;
        switchNetworkStyle: (el: HTMLInputElement) => Promise<void>;
        setOutputResolution: (height: string) => void;
        setCompareSplit: (value: string) => void;
        showSaveFilePicker: (options?: any) => Promise<FileSystemFileHandle>;
        showOpenFilePicker: (options?: any) => Promise<FileSystemFileHandle[]>;
        togglePause: () => void;
    }
}

document.addEventListener("DOMContentLoaded", index);

//===================  Initial Load ===========================

/**
 * Main initialization function called on page load
 */
async function index(): Promise<void> {
    Alpine.store('state', 'init');
    Alpine.store('progress', 0);
    Alpine.store('eta', 'Ready');
    Alpine.store('outputHeight', outputHeight);

    Alpine.start();
    document.body.style.display = "block";

    upscaled_canvas = document.getElementById("upscaled") as HTMLCanvasElement;
    original_canvas = document.getElementById('original') as HTMLCanvasElement;

    if (!("VideoEncoder" in window)) return showUnsupported("WebCodecs");

    if (!window.showSaveFilePicker) return showUnsupported("File Write System API");

    worker.postMessage({ cmd: 'isSupported' } satisfies WorkerRequestMessage);

    window.chooseFile = chooseFile;
    window.setCompareSplit = (value: string) => {
        const split = Number(value);
        if (Number.isFinite(split)) {
            document.getElementById('image-compare')?.style.setProperty('--split', `${Math.min(100, Math.max(0, split))}%`);
        }
    };
}

/**
 * Show unsupported browser feature message
 */
function showUnsupported(text: string): void {
    Alpine.store('component', text);
    Alpine.store('state', 'unsupported');
}

/**
 * Prompt user to choose a video file using File System Access API
 */
async function chooseFile(e?: Event): Promise<void> {
    try {
        const [fileHandle] = await window.showOpenFilePicker({
            types: [{
                description: 'Video Files',
                accept: { 'video/mp4': ['.mp4'] }
            }],
            multiple: false
        });

        await loadVideo(fileHandle);
    } catch (e) {
        // User cancelled file picker
        console.log('File selection cancelled');
    }
}

//===================  Preview ===========================

/**
 * Load video file from FileSystemFileHandle
 */
async function loadVideo(fileHandle: FileSystemFileHandle): Promise<void> {
    Alpine.store('state', 'loading');

    // Store the file handle for later processing
    inputFileHandle = fileHandle;

    // Get the file to create a preview
    const file = await fileHandle.getFile();

    // Set up download name
    download_name = file.name.split(".")[0] + "-upscaled.mp4";
    Alpine.store('download_name', download_name);
    Alpine.store('filename', file.name);

    // Read file for preview setup
    const arrayBuffer = await file.arrayBuffer();
    await setupPreview(arrayBuffer);
}

/**
 * Set up the preview UI with before/after comparison
 */
async function setupPreview(data: ArrayBuffer): Promise<void> {
    video = document.createElement('video');

    const fileBlob = new Blob([data], { type: "video/mp4" });

    video.src = URL.createObjectURL(fileBlob);

    const imageCompare = document.getElementById('image-compare-outer') as HTMLElement;



    video.onloadeddata = async function (){



        Alpine.store('width', video.videoWidth);
        Alpine.store('height', video.videoHeight);
        upscaled_canvas.width = video.videoWidth*2;
        upscaled_canvas.height = video.videoHeight*2;
        original_canvas.width = video.videoWidth*2;
        original_canvas.height = video.videoHeight*2;


        const aspectRatio = video.videoWidth / video.videoHeight;
        const maxCompareWidth = Math.max(1, Math.min(860, window.innerWidth - 56));
        const requestedCompareHeight = window.matchMedia('(max-width: 640px)').matches ? 240 : Math.min(520, Math.round(window.innerHeight * 0.62));
        compareHeight = Math.min(requestedCompareHeight, Math.round(maxCompareWidth / aspectRatio));
        compareWidth = Math.round(aspectRatio * compareHeight);
        imageCompare.style.height = `${compareHeight}px`;
        imageCompare.style.width = `${compareWidth}px`;
        imageCompare.style.margin = 'auto';
        imageCompare.style.position = 'relative';
        const compareInner = document.getElementById('image-compare') as HTMLElement;
        compareInner.style.height = `${compareHeight}px`;
        compareInner.style.width = `${compareWidth}px`;
        compareInner.style.setProperty('--stage-width', `${compareWidth}px`);
        window.setCompareSplit('50');
        upscaled_canvas.style.width = `${compareWidth}px`;
        upscaled_canvas.style.height = `${compareHeight}px`;
        original_canvas.style.width = `${compareWidth}px`;
        original_canvas.style.height = `${compareHeight}px`;


        document.getElementById('compare-before-label')!.textContent = `${video.videoHeight}p Original`;
        document.getElementById('compare-after-label')!.textContent = `${video.videoHeight * 2}p AI Upscaled`;
        video.currentTime = video.duration * 0.2 || 0;
        if(video.requestVideoFrameCallback)  video.requestVideoFrameCallback(showPreview);
        else requestAnimationFrame(showPreview);

        window.togglePause = function () {
            const currentState = Alpine.store('state');
            if (currentState === 'processing') {
                worker.postMessage({ cmd: 'pause' } satisfies WorkerRequestMessage);
            } else if (currentState === 'paused') {
                worker.postMessage({ cmd: 'resume' } satisfies WorkerRequestMessage);
            }
        };

    }




    async function showPreview(){

        const fullScreenButton = document.getElementById('full-screen');


        window.initRecording = initRecording;
        window.fullScreenPreview = fullScreenPreview;

        const bitmap = await createImageBitmap(video);


        const selectedNetwork = getSelectedNetwork();
        const upscaled = upscaled_canvas.transferControlToOffscreen();
        const original =    original_canvas.transferControlToOffscreen();


        worker.postMessage({cmd: "init", data: {
                bitmap,
                upscaled,
                original,
                ...selectedNetwork,
                resolution: {
                    width: video.videoWidth,
                    height: video.videoHeight
                }

            }}, [bitmap, upscaled, original]);


        Alpine.store('style', modelType);
        updateModelHint();









        function setFullScreenLocation(){
            const containerWidth = compareWidth;
            const containerHeight = compareHeight;
            
            // Position at bottom-right of the preview container (with small padding)
            fullScreenButton.style.left = `${imageCompare.offsetLeft + containerWidth - 20}px`;
            fullScreenButton.style.top = `${imageCompare.offsetTop + containerHeight - 20}px`;
        }

        setTimeout(setFullScreenLocation, 20);
        setTimeout(setFullScreenLocation, 60);
        setTimeout(setFullScreenLocation, 200);





        imageCompare.addEventListener('fullscreenchange', function () {
            if(!document.fullscreenElement){
                // Reset canvas styles
                upscaled_canvas.style.width = `${compareWidth}px`;
                upscaled_canvas.style.height = `${compareHeight}px`;
                original_canvas.style.width = `${compareWidth}px`;
                original_canvas.style.height = `${compareHeight}px`;
                
                // Reset container styles to original preview dimensions
                const imageCompareOuter = document.getElementById('image-compare-outer');
                const imageCompareInner = document.getElementById('image-compare');
                
                // Reset outer container
                imageCompareOuter.style.width = ``;
                imageCompareOuter.style.height = `${compareHeight}px`;
                imageCompareOuter.style.backgroundColor = ``;
                imageCompareOuter.style.display = ``;
                imageCompareOuter.style.justifyContent = ``;
                imageCompareOuter.style.alignItems = ``;
                
                // Reset inner container to original preview size
                imageCompareInner.style.height = `${compareHeight}px`;
                imageCompareInner.style.width = `${compareWidth}px`;
                imageCompareInner.style.setProperty('--stage-width', `${compareWidth}px`);
                imageCompareInner.style.margin = 'auto';
                imageCompareInner.style.position = 'relative';
            }
        });

        refreshOutputEstimate();


        function canvasFullScreen(){
            // Calculate aspect ratios
            const videoAspectRatio = video.videoWidth / video.videoHeight;
            const screenAspectRatio = window.innerWidth / window.innerHeight;
            
            let displayWidth, displayHeight;

            const imageCompareOuter = document.getElementById('image-compare-outer');
            const imageCompareInner = document.getElementById('image-compare');
            
            // If video is wider than screen, fit to width (letterbox on top/bottom)
            if (videoAspectRatio > screenAspectRatio) {
                displayWidth = window.innerWidth;
                displayHeight = window.innerWidth / videoAspectRatio;
            } 
            // If video is taller than screen, fit to height (pillarbox on sides)
            else {
                displayWidth = window.innerHeight * videoAspectRatio;
                displayHeight = window.innerHeight;
            }
            
            // Style the outer container to fill screen with black background and center content
            imageCompareOuter.style.width = `${window.innerWidth}px`;
            imageCompareOuter.style.height = `${window.innerHeight}px`;
            imageCompareOuter.style.backgroundColor = 'black';
            imageCompareOuter.style.display = 'flex';
            imageCompareOuter.style.justifyContent = 'center';
            imageCompareOuter.style.alignItems = 'center';
            

            console.log("Image Compare Outer", imageCompareOuter);
            console.log("Image Compare Inner", imageCompareInner);
            // Size the inner container to maintain aspect ratio
            imageCompareInner.style.width = `${displayWidth}px`;
            imageCompareInner.style.height = `${displayHeight}px`;
            imageCompareInner.style.setProperty('--stage-width', `${displayWidth}px`);
            
            // Let the canvases fill their parent container
            upscaled_canvas.style.width = `${displayWidth}px`;
            upscaled_canvas.style.height = `${displayHeight}px`;
            original_canvas.style.width = `${displayWidth}px`;
            original_canvas.style.height = `${displayHeight}px`;
        }

        async function fullScreenPreview(e) {
            imageCompare.requestFullscreen();
            setTimeout(canvasFullScreen, 20);
            setTimeout(canvasFullScreen, 60);
            setTimeout(canvasFullScreen, 200);

        }






        window.switchNetworkSize = async function(el: HTMLInputElement){
            if(el.value !== size){
                size = el.value as NetworkSize;
                updateModelHint();

                await updateNetwork();
            }
        }

        window.switchNetworkStyle = async function(el: HTMLInputElement){
            if(el.value !== modelType){
                modelType = el.value as ModelType;
                Alpine.store('style', modelType);
                updateModelHint();
                await updateNetwork();
            }
        }

        window.setOutputResolution = (height: string) => {
            outputHeight = Number(height);
            refreshOutputEstimate();
        }



    }

}


/**
 * Handle messages from the video processing worker
 */
worker.onmessage = function (event: MessageEvent<WorkerResponseMessage>) {
    if (event.data.cmd === 'ready') {
        Alpine.store('state', 'preview');
    } else if (event.data.cmd === 'isSupported') {
        const supported = event.data.data;

        if (!supported) return showUnsupported("WebGPU");

    } else if (event.data.cmd === 'progress') {
        Alpine.store('progress', event.data.data);
        if (Alpine.store('state') !== 'paused') {
            Alpine.store('state', 'processing');
        }

    } else if (event.data.cmd === 'process') {
        Alpine.store('state', 'processing');
        Alpine.store('progress', 0);
        Alpine.store('eta', 'Preparing video and GPU models...');

    } else if (event.data.cmd === 'error') {
        showError(event.data.data);

    } else if (event.data.cmd === 'eta') {
        Alpine.store('eta', event.data.data);

    } else if (event.data.cmd === 'finished') {
        Alpine.store('state', 'complete');
        Alpine.store('download_url', event.data.data ? window.URL.createObjectURL(event.data.data) : null);
    }
    else if (event.data.cmd === 'paused') {
        Alpine.store('state', 'paused');
    } else if (event.data.cmd === 'resumed') {
        Alpine.store('state', 'processing');
    }
};

worker.addEventListener('error', (event) => {
    showError(event.message || 'The video worker stopped unexpectedly.');
});

worker.addEventListener('messageerror', () => {
    showError('The video worker could not read a message. Please reload and try again.');
});



/**
 * Switch to a different upscaling network
 */
async function updateNetwork(): Promise<void> {
    const bitmap = await createImageBitmap(video);

    worker.postMessage({
        cmd: 'network',
        data: {
            ...getSelectedNetwork(),
            bitmap,
        }
    } satisfies WorkerRequestMessage);
}

function getOutputResolution(): { width: number; height: number } {
    const height = outputHeight;
    const width = Math.max(2, Math.round((video.videoWidth / video.videoHeight * height) / 2) * 2);
    return { width, height };
}

function refreshOutputEstimate(): void {
    if (!video) return;
    const { width, height } = getOutputResolution();
    const estimatedSize = (getBitrate() / 8 + 128 / 8) * video.duration;
    Alpine.store('outputWidth', width);
    Alpine.store('outputHeight', height);
    Alpine.store('size', humanFileSize(estimatedSize));
    Alpine.store('target', estimatedSize > MAX_FILE_BLOB_SIZE ? 'writer' : 'blob');
}
//===================  Process ===========================

/**
 * Start the video upscaling process
 */
async function initRecording(): Promise<void> {
    Alpine.store('state', 'loading');

    const estimated_size = (getBitrate() / 8 + 128 / 8) * video.duration; // Output video plus audio

    let outputHandle: FileSystemFileHandle | undefined;

    // Max Blob size - 10 MB (for testing, should be much higher in production)
    if (estimated_size > MAX_FILE_BLOB_SIZE) {
        try {
            outputHandle = await showFilePicker();
        } catch (e) {
            console.warn("User aborted request");
            return Alpine.store('state', 'preview');
        }
    }

    worker.postMessage({
        cmd: "process",
        inputHandle: inputFileHandle,
        outputHandle,
        outputResolution: getOutputResolution(),
        wasmFilePath: new URL('wasm-files/web-demuxer.wasm', window.location.href).href
    } satisfies WorkerRequestMessage);
}

/**
 * Display error message to user
 */
function showError(message: string): void {
    Alpine.store('state', 'error');
    Alpine.store('error', message);
}

/**
 * Calculate target bitrate based on video resolution
 */
function getBitrate(): number {
    const { width, height } = getOutputResolution();
    return 2.5e6 * (width * height) / (1280 * 720);
}

/**
 * Format bytes into human-readable file size
 */
function humanFileSize(bytes: number, si: boolean = false, dp: number = 1): string {
    const thresh = si ? 1000 : 1024;

    if (Math.abs(bytes) < thresh) {
        return bytes + ' B';
    }

    const units = si
        ? ['kB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB']
        : ['KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB', 'ZiB', 'YiB'];
    let u = -1;
    const r = 10 ** dp;

    do {
        bytes /= thresh;
        ++u;
    } while (Math.round(Math.abs(bytes) * r) / r >= thresh && u < units.length - 1);

    return bytes.toFixed(dp) + ' ' + units[u];
}

/**
 * Show native file picker for saving output video
 */
async function showFilePicker(): Promise<FileSystemFileHandle> {
    const handle = await window.showSaveFilePicker({
        startIn: 'downloads',
        suggestedName: download_name,
        types: [{
            description: 'Video File',
            accept: { 'video/mp4': ['.mp4'] }
        }],
    });

    return handle;
}

















