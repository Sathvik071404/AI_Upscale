import Alpine from 'alpinejs';
import type { ImageModel, PreviewCrop, Resolution, WorkerRequestMessage, WorkerResponseMessage } from './types/worker-messages';

import "./index.css";

const MAX_FILE_BLOB_SIZE=1900*1024*1024; //Just under 2GB, max ArrayBufferSize
// shortcut: cap the preview's longest output edge at 640px; tune to the device display budget if preview latency is measured.
const PREVIEW_MAX_OUTPUT_EDGE = 640;
const MAX_IMAGE_OUTPUT_EDGE = 8192;
/** Best-effort pre-decode dimension probe for common image formats to bound decode memory.
 * Returns { width, height } when the header can be read, else null (no guard applied).
 */
async function probeImageSource(file: File): Promise<{ width: number; height: number } | null> {
    const head = new Uint8Array(await file.slice(0, 32768).arrayBuffer());
    // PNG: IHDR width/height at byte offsets 16..23 (fixed layout)
    if (head.length >= 24 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) {
        return { width: (head[16] << 24) | (head[17] << 16) | (head[18] << 8) | head[19],
                 height: (head[20] << 24) | (head[21] << 16) | (head[22] << 8) | head[23] };
    }
    // GIF87a/89a: logical screen dimensions at bytes 6..9 (little-endian)
    if (head.length >= 10 && head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46) {
        return { width: head[6] | (head[7] << 8), height: head[8] | (head[9] << 8) };
    }
    // BMP: width at bytes 18..21, height at 22..25 (may be negative/top-down)
    if (head.length >= 26 && head[0] === 0x42 && head[1] === 0x4d) {
        const w = (head[18] | (head[19] << 8) | (head[20] << 16) | (head[21] << 24)) >>> 0;
        const h = (head[22] | (head[23] << 8) | (head[24] << 16) | (head[25] << 24)) >>> 0;
        return { width: w, height: h & 0x7fffffff };
    }
    // JPEG: scan for a SOF0..SOF15 marker carrying dimensions
    let off = 2;
    while (off + 9 < head.length) {
        if (head[off] === 0xff) {
            const marker = head[off + 1];
            if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) { off += 2; continue; }
            if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
                return { height: (head[off + 5] << 8) | head[off + 6], width: (head[off + 7] << 8) | head[off + 8] };
            }
            const segLen = (head[off + 2] << 8) | head[off + 3];
            off += 2 + segLen;
        } else {
            off += 1;
        }
    }
    return null;
}
const PREVIEW_FRAME_COUNT = 5;

// Web Worker for local image and video processing
const worker = new Worker(new URL('./worker.ts', import.meta.url));
let imageWorker: Worker | null = null;
let imageWorkerInitialized = false;

// Canvas and video elements
let upscaled_canvas: HTMLCanvasElement;
let original_canvas: HTMLCanvasElement;
let videoUpscaledCanvas: HTMLCanvasElement;
let videoOriginalCanvas: HTMLCanvasElement;
let imageUpscaledCanvas: HTMLCanvasElement;
let imageOriginalCanvas: HTMLCanvasElement;
let video: HTMLVideoElement;
let imageBitmap: ImageBitmap | null = null;
let imageDimensions: Resolution | null = null;
let isImage = false;
let sourceObjectUrl: string | null = null;

// Network selection
type NetworkSize = 'small' | 'medium' | 'large';
type ModelType = 'sharpen' | 'detail';

let size: NetworkSize = 'medium';
let modelType: ModelType = 'detail';
let outputHeight = 1440;
let imageScale: 2 | 4 = 2;
let imageModel: ImageModel = 'general';
let compareHeight = 460;
let compareWidth = 0;

// Video data
let download_name: string;
let inputFileHandle: FileSystemFileHandle;
let inputFileSize = 0;
let previewRequestId = 0;
let previewCropX = 0.25;
let previewCropY = 0.25;
let previewFrameTimes: number[] = [];
let selectedPreviewFrame = 0;
let previewFramesAreReady = false;
let frameSelectionPending = false;
let previewFramesReady: Promise<void> = Promise.resolve();

// Sharpen uses Anime4K real-life CNN weights; Detail uses WebSR GAN or Real-ESRGAN weights.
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
            ? 'Real-ESRGAN x4v3 detail model · selected automatically for 4K and 4× images'
            : 'WebSR GAN-' + (size === 'medium' ? 'M' : 'S') + ' 2× detail model · 4K and 4× images use Real-ESRGAN x4'
        : 'Anime4K real-life CNN weights · for soft or compressed video');
}

function selectModel(style: ModelType, quality: NetworkSize): boolean {
    const changed = modelType !== style || size !== quality;
    modelType = style;
    size = quality;
    (document.getElementById(`model-${style}`) as HTMLInputElement).checked = true;
    const qualityId = quality === 'small' ? 'quality-lite' : quality === 'medium' ? 'quality-balanced' : 'quality-max';
    (document.getElementById(qualityId) as HTMLInputElement).checked = true;
    Alpine.store('style', modelType);
    updateModelHint();
    return changed;
}

// Declare global window functions for Alpine to call and File System Access API
declare global {
    interface Window {
        chooseFile: () => Promise<void>;
        initRecording: () => Promise<void>;
        fullScreenPreview: () => Promise<void>;
        switchNetworkSize: (el: HTMLInputElement) => Promise<void>;
        switchNetworkStyle: (el: HTMLInputElement) => Promise<void>;
        setOutputResolution: (height: string) => void;
        setImageScale: (scale: string) => void;
        setImageModel: (model: string) => void;
        selectPreviewFrame: (index: number) => Promise<void>;
        setCompareSplit: (value: string, target?: string) => void;
        showSaveFilePicker: (options?: any) => Promise<FileSystemFileHandle>;
        showOpenFilePicker: (options?: any) => Promise<FileSystemFileHandle[]>;
        togglePause: () => void;
    }
}

document.addEventListener("DOMContentLoaded", index);

function initializeThemeToggle(): void {
    const button = document.getElementById('theme-toggle');
    if (!button) return;

    const themeStorageKey = 'upscale-studio-theme';
    const themeExpiryKey = 'upscale-studio-theme-expiry';
    const themeRetentionMs = 180 * 24 * 60 * 60 * 1000;
    let theme: 'dark' | 'light' = 'dark';
    try {
        const storedTheme = localStorage.getItem(themeStorageKey);
        const expiresAt = Number(localStorage.getItem(themeExpiryKey));
        if ((storedTheme === 'light' || storedTheme === 'dark') && Number.isFinite(expiresAt) && expiresAt > Date.now()) {
            theme = storedTheme;
        } else {
            localStorage.removeItem(themeStorageKey);
            localStorage.removeItem(themeExpiryKey);
        }
    } catch { }

    const applyTheme = (nextTheme: 'dark' | 'light'): void => {
        document.documentElement.dataset.theme = nextTheme;
        button.setAttribute('aria-label', `Switch to ${nextTheme === 'dark' ? 'light' : 'dark'} mode`);
        button.querySelector('.theme-toggle-icon')!.textContent = nextTheme === 'dark' ? '☼' : '☾';
        button.querySelector('.theme-toggle-label')!.textContent = nextTheme === 'dark' ? 'Light mode' : 'Dark mode';
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', nextTheme === 'dark' ? '#070b13' : '#eef8fc');
        try {
            localStorage.setItem(themeStorageKey, nextTheme);
            localStorage.setItem(themeExpiryKey, String(Date.now() + themeRetentionMs));
        } catch { }
    };

    applyTheme(theme);
    button.addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
}

function initializePrivacyNotice(): void {
    const banner = document.getElementById('privacy-banner');
    const dismiss = document.getElementById('privacy-banner-dismiss');
    if (!banner || !dismiss) return;

    try {
        banner.hidden = sessionStorage.getItem('upscale-studio-privacy-notice') === 'dismissed';
    } catch {
        banner.hidden = false;
    }
    dismiss.addEventListener('click', () => {
        banner.hidden = true;
        try {
            sessionStorage.setItem('upscale-studio-privacy-notice', 'dismissed');
        } catch { }
    });
}

//===================  Initial Load ===========================

/**
 * Main initialization function called on page load
 */
async function index(): Promise<void> {
    Alpine.store('state', 'init');
    Alpine.store('progress', 0);
    Alpine.store('eta', 'Ready');
    Alpine.store('outputHeight', outputHeight);
    Alpine.store('timeEstimate', 'Measuring…');
    Alpine.store('previewUpdating', false);
    Alpine.store('previewError', '');
    Alpine.store('previewCropDescription', '');
    Alpine.store('isImage', false);
    Alpine.store('imageScale', imageScale);
    Alpine.store('imageModel', imageModel);
    Alpine.store('imageModelHint', 'RealESRGAN_x4plus · general image model.');
    Alpine.store('imageCan4x', true);
    Alpine.store('errorTitle', 'Couldn’t process this file');

    initializeThemeToggle();
    initializePrivacyNotice();
    const appRoot = new URL('.', document.querySelector<HTMLScriptElement>('script[src$="main.js"]')?.src || document.baseURI);
    const homeLink = document.querySelector<HTMLAnchorElement>('.brand');
    if (homeLink) {
        homeLink.href = appRoot.href;
        homeLink.addEventListener('click', (event) => {
            if (Alpine.store('state') === 'init') return;
            event.preventDefault();
            window.location.assign(homeLink.href);
        });
    }
    document.querySelectorAll<HTMLImageElement>('#home-compare img[src]').forEach((image) => {
        image.src = new URL(image.getAttribute('src') ?? '', appRoot).href;
    });
    Alpine.start();
    document.body.style.display = "block";

    videoUpscaledCanvas = document.getElementById('upscaled') as HTMLCanvasElement;
    videoOriginalCanvas = document.getElementById('original') as HTMLCanvasElement;
    imageUpscaledCanvas = document.getElementById('image-upscaled') as HTMLCanvasElement;
    imageOriginalCanvas = document.getElementById('image-original') as HTMLCanvasElement;

    if (!window.showOpenFilePicker) return showUnsupported("File Open System API");

    worker.postMessage({ cmd: 'isSupported' } satisfies WorkerRequestMessage);

    window.chooseFile = chooseFile;
    window.initRecording = initRecording;
    window.fullScreenPreview = fullScreenPreview;
    window.togglePause = togglePause;
    window.switchNetworkSize = switchNetworkSize;
    window.switchNetworkStyle = switchNetworkStyle;
    window.setOutputResolution = setOutputResolution;
    window.setImageScale = setImageScale;
    window.setImageModel = setImageModel;
    window.selectPreviewFrame = selectPreviewFrame;
    window.setCompareSplit = (value: string, target = 'image-compare') => {
        const split = Number(value);
        if (Number.isFinite(split)) {
            document.getElementById(target)?.style.setProperty('--split', `${Math.min(100, Math.max(0, split))}%`);
        }
    };
    window.addEventListener('resize', fitComparison);
    const compareOuter = document.getElementById('image-compare-outer') as HTMLElement;
    compareOuter.addEventListener('fullscreenchange', () => {
        if (document.fullscreenElement) return;
        compareOuter.style.width = '';
        compareOuter.style.height = '';
        compareOuter.style.backgroundColor = '';
        compareOuter.style.display = '';
        compareOuter.style.justifyContent = '';
        compareOuter.style.alignItems = '';
        requestAnimationFrame(fitComparison);
    });
}

/**
 * Show unsupported browser feature message
 */
function showUnsupported(text: string): void {
    Alpine.store('component', text);
    Alpine.store('state', 'unsupported');
}

function fitComparison(): void {
    const source = getInputDimensions();
    if (!source || document.fullscreenElement) return;

    const frame = document.getElementById('image-compare-outer') as HTMLElement;
    const stage = document.getElementById('image-compare') as HTMLElement;
    if (!frame.clientWidth || !frame.clientHeight) return;

    const scale = Math.min(frame.clientWidth / source.width, frame.clientHeight / source.height);
    compareWidth = Math.round(source.width * scale);
    compareHeight = Math.round(source.height * scale);
    stage.style.width = `${compareWidth}px`;
    stage.style.height = `${compareHeight}px`;
    stage.style.setProperty('--stage-width', `${compareWidth}px`);
    upscaled_canvas.style.width = `${compareWidth}px`;
    upscaled_canvas.style.height = `${compareHeight}px`;
    original_canvas.style.width = `${compareWidth}px`;
    original_canvas.style.height = `${compareHeight}px`;
}

function updateUpscaledPreviewLabel(outputResolution: Resolution): void {
    const label = document.getElementById('compare-after-label');
    const resolutionLabel = isImage
        ? `${imageScale}× ${imageModel === 'anime' ? 'Anime' : 'General'} AI`
        : outputResolution.height >= 2160 ? '4K' : `${outputResolution.height}p`;
    if (label) label.textContent = `${resolutionLabel} ${isImage ? 'Preview' : `${modelType === 'detail' ? 'Detail' : 'Sharpen'} Preview`}`;
}

function updateEstimatedTime(renderTimeMs: number): void {
    if (isImage || !video || !Number.isFinite(video.duration) || !Number.isFinite(renderTimeMs) || renderTimeMs <= 0) return;

    const crop = getPreviewCrop();
    const previewArea = crop.width * crop.height / (video.videoWidth * video.videoHeight);
    // shortcut: the 8–12× allowance keeps inference-only timing conservative; replace with local export benchmarks when available.
    const fullFrameMinutes = video.duration * 30 * renderTimeMs / 1000 / previewArea / 60;
    const lowMinutes = Math.max(1, Math.ceil(fullFrameMinutes * 8));
    const highMinutes = Math.max(lowMinutes + 1, Math.ceil(fullFrameMinutes * 12));
    Alpine.store('timeEstimate', `~${formatEstimateMinutes(lowMinutes)}–${formatEstimateMinutes(highMinutes)}`);
}

function formatEstimateMinutes(minutes: number): string {
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    return remainder ? `${hours} hr ${remainder} min` : `${hours} hr`;
}

function getPreviewCrop(): PreviewCrop {
    const source = getInputDimensions();
    if (!source) throw new Error('No image or video is loaded');
    const fraction = getPreviewCropFraction();
    const width = Math.max(2, Math.min(source.width, Math.round(source.width * fraction)));
    const height = Math.max(2, Math.min(source.height, Math.round(source.height * fraction)));
    return {
        x: Math.min(source.width - width, Math.round(previewCropX * source.width)),
        y: Math.min(source.height - height, Math.round(previewCropY * source.height)),
        width,
        height,
    };
}

function getPreviewResolution(): Resolution {
    const source = getInputDimensions();
    if (!source) throw new Error('No image or video is loaded');
    const crop = getPreviewCrop();
    const output = getOutputResolution();
    return {
        width: Math.max(2, Math.round(output.width * crop.width / source.width / 2) * 2),
        height: Math.max(2, Math.round(output.height * crop.height / source.height / 2) * 2),
    };
}

function getInputDimensions(): Resolution | null {
    if (isImage && imageDimensions) return imageDimensions;
    if (video?.videoWidth && video.videoHeight) return { width: video.videoWidth, height: video.videoHeight };
    return null;
}

function getPreviewCropFraction(): number {
    const output = getOutputResolution();
    return Math.min(1, PREVIEW_MAX_OUTPUT_EDGE / Math.max(output.width, output.height));
}

function resizePreviewCrop(previousFraction: number): void {
    const fraction = getPreviewCropFraction();
    const centerX = previewCropX + previousFraction / 2;
    const centerY = previewCropY + previousFraction / 2;
    previewCropX = Math.max(0, Math.min(1 - fraction, centerX - fraction / 2));
    previewCropY = Math.max(0, Math.min(1 - fraction, centerY - fraction / 2));
    updateCropBox();
}

function updateCropBox(): void {
    const box = document.getElementById('preview-crop-box');
    if (!box) return;
    const fraction = getPreviewCropFraction();
    box.style.left = `${previewCropX * 100}%`;
    box.style.top = `${previewCropY * 100}%`;
    box.style.width = `${fraction * 100}%`;
    box.style.height = `${fraction * 100}%`;
    box.setAttribute('aria-label', `Selected preview area, ${Math.round(previewCropX * 100)}% from left and ${Math.round(previewCropY * 100)}% from top. Use arrow keys to move.`);
}

function updateCropDescription(): void {
    const crop = getPreviewCrop();
    const output = getPreviewResolution();
    const frame = isImage || !previewFrameTimes.length ? '' : ` · Frame ${formatTimestamp(previewFrameTimes[selectedPreviewFrame])}`;
    Alpine.store('previewCropDescription', `Selected crop ${crop.width} × ${crop.height} → ${output.width} × ${output.height}${frame}.`);
}

function setPreviewCropFromPointer(event: PointerEvent, offsetX: number, offsetY: number): void {
    const overview = document.getElementById('preview-navigator-wrap') as HTMLElement;
    const bounds = overview.getBoundingClientRect();
    const fraction = getPreviewCropFraction();
    previewCropX = Math.min(1 - fraction, Math.max(0, (event.clientX - bounds.left - offsetX) / bounds.width));
    previewCropY = Math.min(1 - fraction, Math.max(0, (event.clientY - bounds.top - offsetY) / bounds.height));
    updateCropBox();
}

function setupCropNavigator(): void {
    const overview = document.getElementById('preview-navigator-wrap') as HTMLElement;
    const box = document.getElementById('preview-crop-box') as HTMLElement;
    let dragging = false;
    let offsetX = 0;
    let offsetY = 0;
    let moved = false;
    let startX = previewCropX;
    let startY = previewCropY;

    const source = getInputDimensions();
    if (!source) return;
    overview.style.setProperty('--source-aspect', `${source.width} / ${source.height}`);
    updateCropBox();
    updateCropDescription();

    overview.addEventListener('pointerdown', event => {
        if (Alpine.store('state') !== 'preview') return;
        const bounds = overview.getBoundingClientRect();
        const pointerX = event.clientX - bounds.left;
        const pointerY = event.clientY - bounds.top;
        const onCropBox = event.target === box;
        const fraction = getPreviewCropFraction();
        offsetX = onCropBox ? pointerX - previewCropX * bounds.width : fraction * bounds.width / 2;
        offsetY = onCropBox ? pointerY - previewCropY * bounds.height : fraction * bounds.height / 2;
        startX = previewCropX;
        startY = previewCropY;
        dragging = true;
        moved = false;
        overview.setPointerCapture(event.pointerId);
        setPreviewCropFromPointer(event, offsetX, offsetY);
        event.preventDefault();
    });
    overview.addEventListener('pointermove', event => {
        if (dragging) {
            moved = true;
            setPreviewCropFromPointer(event, offsetX, offsetY);
        }
    });
    const finishDrag = () => {
        if (!dragging) return;
        dragging = false;
        if (moved || previewCropX !== startX || previewCropY !== startY) {
            updateCropDescription();
            queuePreviewRefresh();
        }
    };
    overview.addEventListener('pointerup', finishDrag);
    overview.addEventListener('pointercancel', finishDrag);
    box.addEventListener('keydown', event => {
        if (Alpine.store('state') !== 'preview') return;
        const step = event.shiftKey ? 0.01 : 0.05;
        const fraction = getPreviewCropFraction();
        if (event.key === 'ArrowLeft') previewCropX = Math.max(0, previewCropX - step);
        else if (event.key === 'ArrowRight') previewCropX = Math.min(1 - fraction, previewCropX + step);
        else if (event.key === 'ArrowUp') previewCropY = Math.max(0, previewCropY - step);
        else if (event.key === 'ArrowDown') previewCropY = Math.min(1 - fraction, previewCropY + step);
        else return;
        event.preventDefault();
        updateCropBox();
        updateCropDescription();
        queuePreviewRefresh();
    });
}

/** Select a local image or video; unsupported files get a visible error instead of an empty filter. */
async function chooseFile(): Promise<void> {
    try {
        const [fileHandle] = await window.showOpenFilePicker({
            types: [
                { description: 'Video files', accept: { 'video/mp4': ['.mp4'] } },
                { description: 'Image files', accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.avif', '.bmp', '.gif'] } }
            ],
            excludeAcceptAllOption: true,
            multiple: false
        });
        if (fileHandle) await loadFile(fileHandle);
    } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        showError(error instanceof Error ? error.message : String(error));
    }
}

async function loadFile(fileHandle: FileSystemFileHandle): Promise<void> {
    Alpine.store('state', 'loading');
    const file = await fileHandle.getFile();
    const extension = file.name.toLowerCase().match(/\.[^.]+$/)?.[0] ?? '';
    const image = file.type.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.webp', '.avif', '.bmp', '.gif'].includes(extension);
    const videoFile = file.type.startsWith('video/') || ['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi'].includes(extension);

    if (!image && !videoFile) {
        showError('Choose a supported image or MP4 video file.', 'Unsupported file type');
        return;
    }
    if (videoFile && file.type !== 'video/mp4' && extension !== '.mp4') {
        showError('This video format is not supported yet. Choose an MP4 video or an image.', 'Unsupported video format');
        return;
    }
    if (videoFile && !('VideoEncoder' in window)) {
        showUnsupported('WebCodecs');
        return;
    }

    Alpine.store('filename', file.name);
    inputFileSize = file.size;
    if (sourceObjectUrl) URL.revokeObjectURL(sourceObjectUrl);

    if (image) {
        isImage = true;
        Alpine.store('isImage', true);
        imageScale = 2;
        Alpine.store('imageScale', imageScale);
        imageModel = 'general';
        Alpine.store('imageModel', imageModel);
        Alpine.store('imageModelHint', 'RealESRGAN_x4plus · general image model.');
        (document.getElementById('image-model-general') as HTMLInputElement).checked = true;
        try {
            imageBitmap?.close();
            const probed = await probeImageSource(file);
            if (probed && Math.max(probed.width, probed.height) > MAX_IMAGE_OUTPUT_EDGE / 2) {
                showError('This image is too large for a 2x output under the 8K limit.', 'Image is too large');
                return;
            }
            imageBitmap = await createImageBitmap(file);
            imageDimensions = { width: imageBitmap.width, height: imageBitmap.height };
            if (Math.max(imageBitmap.width, imageBitmap.height) * 2 > MAX_IMAGE_OUTPUT_EDGE) {
                imageBitmap.close();
                imageBitmap = null;
                imageDimensions = null;
                showError('This image is too large for a 2x output under the 8K limit.', 'Image is too large');
                return;
            }
            Alpine.store('imageCan4x', Math.max(imageBitmap.width, imageBitmap.height) * 4 <= MAX_IMAGE_OUTPUT_EDGE);
            download_name = `${file.name.replace(/\.[^.]+$/, '')}-upscaled.png`;
            Alpine.store('download_name', download_name);
            await setupPreview();
        } catch (error) {
            imageBitmap?.close();
            imageBitmap = null;
            imageDimensions = null;
            showError(error instanceof Error ? error.message : String(error), 'Could not open image');
        }
        return;
    }

    isImage = false;
    Alpine.store('isImage', false);
    inputFileHandle = fileHandle;
    download_name = `${file.name.replace(/\.[^.]+$/, '')}-upscaled.mp4`;
    Alpine.store('download_name', download_name);
    sourceObjectUrl = URL.createObjectURL(file);
    video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.onerror = () => showError('This MP4 could not be decoded by your browser. Try an MP4 encoded with H.264.', 'Could not open video');
    video.onloadeddata = () => {
        video.onloadeddata = null;
        void setupPreview().catch(error => showError(error instanceof Error ? error.message : String(error), 'Could not prepare video'));
    };
    video.src = sourceObjectUrl;
}

async function setupPreview(): Promise<void> {
    const source = getInputDimensions();
    if (!source) throw new Error('The selected file did not contain readable image data.');

    upscaled_canvas = isImage ? imageUpscaledCanvas : videoUpscaledCanvas;
    original_canvas = isImage ? imageOriginalCanvas : videoOriginalCanvas;

    Alpine.store('width', source.width);
    Alpine.store('height', source.height);
    refreshOutputEstimate();
    const crop = getPreviewCrop();
    const previewResolution = getPreviewResolution();
    if (!isImage || !imageWorkerInitialized) {
        upscaled_canvas.width = previewResolution.width;
        upscaled_canvas.height = previewResolution.height;
        original_canvas.width = crop.width * 2;
        original_canvas.height = crop.height * 2;
    }

    const aspectRatio = source.width / source.height;
    const maxCompareWidth = Math.max(1, Math.min(860, window.innerWidth - 56));
    const requestedCompareHeight = window.matchMedia('(max-width: 640px)').matches ? 240 : Math.min(520, Math.round(window.innerHeight * 0.62));
    compareHeight = Math.min(requestedCompareHeight, Math.round(maxCompareWidth / aspectRatio));
    compareWidth = Math.round(aspectRatio * compareHeight);
    const outer = document.getElementById('image-compare-outer') as HTMLElement;
    outer.style.height = '100%';
    outer.style.width = '100%';
    outer.style.margin = 'auto';
    outer.style.position = 'relative';
    const stage = document.getElementById('image-compare') as HTMLElement;
    const overview = document.getElementById('preview-navigator') as HTMLCanvasElement;
    overview.width = 320;
    overview.height = Math.max(1, Math.round(320 * source.height / source.width));
    setupCropNavigator();
    stage.style.height = `${compareHeight}px`;
    stage.style.width = `${compareWidth}px`;
    stage.style.setProperty('--stage-width', `${compareWidth}px`);
    window.setCompareSplit('50');
    upscaled_canvas.style.width = `${compareWidth}px`;
    upscaled_canvas.style.height = `${compareHeight}px`;
    original_canvas.style.width = `${compareWidth}px`;
    original_canvas.style.height = `${compareHeight}px`;
    document.getElementById('compare-before-label')!.textContent = isImage ? `${source.width} x ${source.height} Original` : `${source.height}p Original`;
    updateUpscaledPreviewLabel(getOutputResolution());
    Alpine.store('previewUpdating', true);

    if (video && Number.isFinite(video.duration) && video.duration > 0) {
        const lastSampleTime = Math.max(0, video.duration - Math.min(0.05, video.duration / 100));
        previewFrameTimes = Array.from({ length: PREVIEW_FRAME_COUNT }, (_, index) => lastSampleTime * index / (PREVIEW_FRAME_COUNT - 1));
        selectedPreviewFrame = 0;
        previewFramesAreReady = false;
        frameSelectionPending = false;
        await seekVideo(previewFrameTimes[0]);
    }

    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    drawNavigator();
    await initializePreviewWorker();
    if (video) {
        previewFramesReady = populatePreviewFrames().catch(error => {
            previewFrameTimes = [];
            previewFramesAreReady = false;
            const strip = document.getElementById('video-frame-strip');
            if (strip) {
                strip.textContent = 'Frame previews are unavailable for this video.';
                strip.setAttribute('aria-busy', 'false');
            }
            console.warn('Could not create video frame previews:', error);
        });
    }
}

async function createPreviewBitmap(crop: PreviewCrop): Promise<ImageBitmap> {
    if (isImage && imageBitmap) return createImageBitmap(imageBitmap, crop.x, crop.y, crop.width, crop.height);
    if (video) {
        await previewFramesReady;
        await seekVideo(previewFrameTimes[selectedPreviewFrame] ?? 0);
        return createImageBitmap(video, crop.x, crop.y, crop.width, crop.height);
    }
    throw new Error('No preview image is available.');
}

async function seekVideo(time: number): Promise<void> {
    if (!video || (Math.abs(video.currentTime - time) < 0.005 && !video.seeking)) return;
    await new Promise<void>((resolve, reject) => {
        const cleanup = () => {
            video.removeEventListener('seeked', onSeeked);
            video.removeEventListener('error', onError);
        };
        const onSeeked = () => { cleanup(); resolve(); };
        const onError = () => { cleanup(); reject(new Error('Could not seek to a preview frame in this video.')); };
        video.addEventListener('seeked', onSeeked, { once: true });
        video.addEventListener('error', onError, { once: true });
        video.currentTime = time;
    });
}

async function populatePreviewFrames(): Promise<void> {
    if (!video || !previewFrameTimes.length) return;
    const strip = document.getElementById('video-frame-strip') as HTMLElement;
    const buttons = Array.from(strip.querySelectorAll<HTMLButtonElement>('.preview-frame'));
    strip.setAttribute('aria-busy', 'true');
    previewFramesAreReady = false;
    updatePreviewFrameButtons();

    for (const [index, button] of buttons.entries()) {
        await seekVideo(previewFrameTimes[index]);
        const canvas = button.querySelector('canvas')!;
        canvas.width = 160;
        canvas.height = Math.max(1, Math.round(160 * video.videoHeight / video.videoWidth));
        canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
        const label = button.querySelector('span')!;
        label.textContent = formatTimestamp(previewFrameTimes[index]);
        button.setAttribute('aria-label', `Preview frame at ${label.textContent}`);
    }

    await seekVideo(previewFrameTimes[selectedPreviewFrame]);
    drawNavigator();
    strip.setAttribute('aria-busy', 'false');
    previewFramesAreReady = true;
    updateCropDescription();
    updatePreviewFrameButtons();
}

function formatTimestamp(time: number): string {
    const seconds = Math.floor(Math.max(0, time));
    const totalMinutes = Math.floor(seconds / 60);
    const clock = `${String(seconds % 60).padStart(2, '0')}`;
    return totalMinutes >= 60
        ? `${Math.floor(totalMinutes / 60)}:${String(totalMinutes % 60).padStart(2, '0')}:${clock}`
        : `${totalMinutes}:${clock}`;
}

function updatePreviewFrameButtons(): void {
    const busy = !previewFramesAreReady || frameSelectionPending || Alpine.store('previewUpdating');
    document.querySelectorAll<HTMLButtonElement>('#video-frame-strip .preview-frame').forEach((button, index) => {
        button.disabled = busy;
        button.classList.toggle('selected', index === selectedPreviewFrame);
        button.setAttribute('aria-pressed', String(index === selectedPreviewFrame));
    });
}

async function selectPreviewFrame(index: number): Promise<void> {
    if (!video || !previewFramesAreReady || frameSelectionPending || index < 0 || index >= previewFrameTimes.length || index === selectedPreviewFrame) return;
    selectedPreviewFrame = index;
    frameSelectionPending = true;
    Alpine.store('previewUpdating', true);
    Alpine.store('previewError', '');
    updatePreviewFrameButtons();
    updateCropDescription();
    try {
        await seekVideo(previewFrameTimes[index]);
        drawNavigator();
        queuePreviewRefresh();
    } catch (error) {
        frameSelectionPending = false;
        Alpine.store('previewUpdating', false);
        Alpine.store('previewError', error instanceof Error ? error.message : String(error));
        updatePreviewFrameButtons();
    }
}

async function initializePreviewWorker(): Promise<void> {
    const source = getInputDimensions()!;
    const crop = getPreviewCrop();
    const bitmap = await createPreviewBitmap(crop);
    if (isImage) {
        const imageProcessor = getImageWorker();
        if (imageWorkerInitialized) {
            imageProcessor.postMessage({
                cmd: 'load',
                data: { bitmap, model: imageModel, outputResolution: getOutputResolution(), previewResolution: getPreviewResolution() }
            }, [bitmap]);
        } else {
            const upscaled = upscaled_canvas.transferControlToOffscreen();
            const original = original_canvas.transferControlToOffscreen();
            imageProcessor.postMessage({
                cmd: 'init',
                data: { bitmap, upscaled, original, model: imageModel, outputResolution: getOutputResolution(), previewResolution: getPreviewResolution() }
            }, [bitmap, upscaled, original]);
            imageWorkerInitialized = true;
        }
        return;
    }

    const upscaled = upscaled_canvas.transferControlToOffscreen();
    const original = original_canvas.transferControlToOffscreen();
    worker.postMessage({
        cmd: 'init',
        data: {
            bitmap,
            upscaled,
            original,
            ...getSelectedNetwork(),
            resolution: source,
            outputResolution: getOutputResolution(),
            previewResolution: getPreviewResolution(),
            previewCrop: crop,
        }
    } satisfies WorkerRequestMessage, [bitmap, upscaled, original]);
    Alpine.store('style', modelType);
    updateModelHint();
}

function togglePause(): void {
    const currentState = Alpine.store('state');
    if (currentState === 'processing') worker.postMessage({ cmd: 'pause' } satisfies WorkerRequestMessage);
    else if (currentState === 'paused') worker.postMessage({ cmd: 'resume' } satisfies WorkerRequestMessage);
}

async function fullScreenPreview(): Promise<void> {
    const outer = document.getElementById('image-compare-outer') as HTMLElement;
    const stage = document.getElementById('image-compare') as HTMLElement;
    const source = getInputDimensions();
    if (!source) return;
    try {
        await outer.requestFullscreen();
        const scale = Math.min(window.innerWidth / source.width, window.innerHeight / source.height);
        compareWidth = Math.round(source.width * scale);
        compareHeight = Math.round(source.height * scale);
        outer.style.width = `${window.innerWidth}px`;
        outer.style.height = `${window.innerHeight}px`;
        outer.style.backgroundColor = '#000';
        outer.style.display = 'flex';
        outer.style.justifyContent = 'center';
        outer.style.alignItems = 'center';
        stage.style.width = `${compareWidth}px`;
        stage.style.height = `${compareHeight}px`;
        stage.style.setProperty('--stage-width', `${compareWidth}px`);
        upscaled_canvas.style.width = original_canvas.style.width = `${compareWidth}px`;
        upscaled_canvas.style.height = original_canvas.style.height = `${compareHeight}px`;
    } catch (error) {
        showError(error instanceof Error ? error.message : String(error), 'Could not open full screen preview');
    }
}

async function switchNetworkSize(el: HTMLInputElement): Promise<void> {
    if (el.value === size) return;
    selectModel(modelType, el.value as NetworkSize);
    await updateNetwork();
}

async function switchNetworkStyle(el: HTMLInputElement): Promise<void> {
    if (el.value === modelType) return;
    selectModel(el.value as ModelType, size);
    await updateNetwork();
}

function setOutputResolution(height: string): void {
    const previousFraction = getPreviewCropFraction();
    outputHeight = Number(height);
    const modelChanged = outputHeight >= 2160 && selectModel('detail', 'large');
    resizePreviewCrop(previousFraction);
    refreshOutputEstimate();
    updateCropDescription();
    if (modelChanged) void updateNetwork();
    else queuePreviewRefresh();
}

function setImageScale(scale: string): void {
    const nextScale = Number(scale);
    if ((nextScale !== 2 && nextScale !== 4) || (nextScale === 4 && !Alpine.store('imageCan4x'))) return;
    const previousFraction = getPreviewCropFraction();
    imageScale = nextScale;
    Alpine.store('imageScale', imageScale);
    resizePreviewCrop(previousFraction);
    refreshOutputEstimate();
    updateUpscaledPreviewLabel(getOutputResolution());
    updateCropDescription();
    queuePreviewRefresh();
}

function setImageModel(model: string): void {
    if (model !== 'general' && model !== 'anime') return;
    imageModel = model;
    Alpine.store('imageModel', imageModel);
    Alpine.store('imageModelHint', imageModel === 'anime'
        ? 'RealESRGAN_x4plus_anime_6B · tuned for anime and illustrations.'
        : 'RealESRGAN_x4plus · general image model.');
    updateUpscaledPreviewLabel(getOutputResolution());
    void updateNetwork();
}

function drawNavigator(): void {
    const source = (isImage ? imageBitmap : video) as CanvasImageSource | null;
    const overview = document.getElementById('preview-navigator') as HTMLCanvasElement;
    if (source) overview.getContext('2d')?.drawImage(source, 0, 0, overview.width, overview.height);
}

/**
 * Handle messages from the video processing worker
 */
worker.onmessage = function (event: MessageEvent<WorkerResponseMessage>) {
    if (event.data.cmd === 'ready') {
        Alpine.store('state', 'preview');
        Alpine.store('previewUpdating', false);
        updatePreviewFrameButtons();
        updateUpscaledPreviewLabel(event.data.data.outputResolution);
        updateEstimatedTime(event.data.data.renderTimeMs);
        requestAnimationFrame(fitComparison);
    } else if (event.data.cmd === 'previewed') {
        if (event.data.data.requestId === previewRequestId) {
            Alpine.store('previewUpdating', false);
            Alpine.store('previewError', '');
            frameSelectionPending = false;
            updatePreviewFrameButtons();
            updateUpscaledPreviewLabel(event.data.data.outputResolution);
            updateEstimatedTime(event.data.data.renderTimeMs);
        }
    } else if (event.data.cmd === 'previewError') {
        if (event.data.data.requestId === previewRequestId) {
            Alpine.store('previewUpdating', false);
            Alpine.store('previewError', event.data.data.message);
            frameSelectionPending = false;
            updatePreviewFrameButtons();
        }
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

    } else if (event.data.cmd === 'imageFinished') {
        Alpine.store('progress', 100);
        Alpine.store('target', 'blob');
        Alpine.store('download_url', URL.createObjectURL(event.data.data));
        imageBitmap?.close();
        imageBitmap = null;
        Alpine.store('state', 'complete');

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

function getImageWorker(): Worker {
    if (imageWorker) return imageWorker;
    imageWorker = new Worker(new URL('./image-worker.ts', import.meta.url));
    imageWorker.onmessage = function (event: MessageEvent<WorkerResponseMessage>) {
        if (event.data.cmd === 'ready') {
            Alpine.store('state', 'preview');
            Alpine.store('previewUpdating', false);
            updateUpscaledPreviewLabel(event.data.data.outputResolution);
            requestAnimationFrame(fitComparison);
        } else if (event.data.cmd === 'previewed' && event.data.data.requestId === previewRequestId) {
            Alpine.store('previewUpdating', false);
            Alpine.store('previewError', '');
            updateUpscaledPreviewLabel(event.data.data.outputResolution);
        } else if (event.data.cmd === 'previewError' && event.data.data.requestId === previewRequestId) {
            Alpine.store('previewUpdating', false);
            Alpine.store('previewError', event.data.data.message);
        } else if (event.data.cmd === 'progress') {
            Alpine.store('progress', event.data.data);
            Alpine.store('state', 'processing');
        } else if (event.data.cmd === 'imageFinished') {
            Alpine.store('progress', 100);
            Alpine.store('target', 'blob');
            Alpine.store('download_url', URL.createObjectURL(event.data.data));
            imageBitmap?.close();
            imageBitmap = null;
            Alpine.store('state', 'complete');
        } else if (event.data.cmd === 'error') {
            showError(event.data.data);
        }
    };
    imageWorker.addEventListener('error', event => showError(event.message || 'The image worker stopped unexpectedly.'));
    imageWorker.addEventListener('messageerror', () => showError('The image worker could not read a message. Please reload and try again.'));
    return imageWorker;
}



/**
 * Switch to a different upscaling network
 */
async function updateNetwork(): Promise<void> {
    const requestId = ++previewRequestId;
    const outputResolution = getOutputResolution();
    const previewResolution = getPreviewResolution();
    Alpine.store('previewUpdating', true);
    Alpine.store('previewError', '');
    updatePreviewFrameButtons();
    try {
        const crop = getPreviewCrop();
        const bitmap = await createPreviewBitmap(crop);
        if (requestId !== previewRequestId) {
            bitmap.close();
            return;
        }
        if (isImage) getImageWorker().postMessage({ cmd: 'model', data: { bitmap, model: imageModel, outputResolution, previewResolution, requestId } }, [bitmap]);
        else worker.postMessage({
            cmd: 'network',
            data: { ...getSelectedNetwork(), bitmap, outputResolution, previewResolution, requestId }
        } satisfies WorkerRequestMessage, [bitmap]);
    } catch (error) {
        if (requestId === previewRequestId) {
            Alpine.store('previewUpdating', false);
            Alpine.store('previewError', error instanceof Error ? error.message : String(error));
            frameSelectionPending = false;
            updatePreviewFrameButtons();
        }
    }
}

function queuePreviewRefresh(): void {
    const requestId = ++previewRequestId;
    const outputResolution = getOutputResolution();
    const previewResolution = getPreviewResolution();
    Alpine.store('previewUpdating', true);
    Alpine.store('previewError', '');
    updatePreviewFrameButtons();

    const crop = getPreviewCrop();
    void createPreviewBitmap(crop).then(bitmap => {
        if (requestId !== previewRequestId) {
            bitmap.close();
            return;
        }
        if (isImage) getImageWorker().postMessage({ cmd: 'preview', data: { bitmap, outputResolution, previewResolution, requestId } }, [bitmap]);
        else worker.postMessage({
            cmd: 'preview',
            data: { bitmap, outputResolution, previewResolution, requestId }
        } satisfies WorkerRequestMessage, [bitmap]);
    }).catch(error => {
        if (requestId === previewRequestId) {
            Alpine.store('previewUpdating', false);
            Alpine.store('previewError', error instanceof Error ? error.message : String(error));
            frameSelectionPending = false;
            updatePreviewFrameButtons();
        }
    });
}

function getOutputResolution(): Resolution {
    const source = getInputDimensions();
    if (!source) return { width: 2, height: 2 };
    if (isImage) return { width: source.width * imageScale, height: source.height * imageScale };
    const height = outputHeight;
    const width = Math.max(2, Math.round((source.width / source.height * height) / 2) * 2);
    return { width, height };
}

function refreshOutputEstimate(): void {
    const source = getInputDimensions();
    if (!source) return;
    const { width, height } = getOutputResolution();
    Alpine.store('outputWidth', width);
    Alpine.store('outputHeight', height);
    if (isImage) {
        Alpine.store('target', 'blob');
        return;
    }
    if (!video) return;
    const conservativeSize = (getBitrate() / 8 + 128 / 8) * video.duration;
    const outputPixelRatio = (width * height) / (source.width * source.height);
    // Heuristic calibrated from the supplied 720p-to-4K example; actual H.264 size varies by content.
    const estimatedSize = inputFileSize * Math.pow(outputPixelRatio, 0.66);
    Alpine.store('size', humanFileSize(estimatedSize, true));
    Alpine.store('target', conservativeSize > MAX_FILE_BLOB_SIZE ? 'writer' : 'blob');
}
//===================  Process ===========================

/**
 * Start the video upscaling process
 */
async function initRecording(): Promise<void> {
    if (isImage && imageBitmap) {
        try {
            const bitmap = await createImageBitmap(imageBitmap);
            Alpine.store('progress', 0);
            Alpine.store('eta', 'Upscaling image on this device…');
            Alpine.store('state', 'processing');
            getImageWorker().postMessage({ cmd: 'processImage', bitmap, outputResolution: getOutputResolution() }, [bitmap]);
        } catch (error) {
            showError(error instanceof Error ? error.message : String(error), 'Could not start image upscale');
        }
        return;
    }

    if (!video || !inputFileHandle) return showError('No video is ready to upscale.');
    Alpine.store('state', 'loading');
    const estimatedSize = (getBitrate() / 8 + 128 / 8) * video.duration;
    let outputHandle: FileSystemFileHandle | undefined;
    if (estimatedSize > MAX_FILE_BLOB_SIZE) {
        if (!window.showSaveFilePicker) {
            Alpine.store('state', 'preview');
            return showError('This video is too large for a browser download, and this browser cannot save directly to disk.');
        }
        try {
            outputHandle = await showFilePicker();
        } catch (error) {
            Alpine.store('state', 'preview');
            if (error instanceof DOMException && error.name === 'AbortError') return;
            return showError(error instanceof Error ? error.message : String(error), 'Could not choose output file');
        }
    }

    worker.postMessage({
        cmd: 'process',
        inputHandle: inputFileHandle,
        outputHandle,
        outputResolution: getOutputResolution(),
        wasmFilePath: new URL('wasm-files/web-demuxer.wasm', window.location.href).href
    } satisfies WorkerRequestMessage);
}

/**
 * Display error message to user
 */
function showError(message: string, title = isImage ? 'Couldn’t finish this image' : 'Couldn’t finish this video'): void {
    imageBitmap?.close();
    imageBitmap = null;
    Alpine.store('state', 'error');
    Alpine.store('error', message);
    Alpine.store('errorTitle', title);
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

















