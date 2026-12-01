const path = require('path');
const webpack = require('webpack');



const CopyWebpackPlugin = require('copy-webpack-plugin');
const { CleanWebpackPlugin } = require('clean-webpack-plugin');
const HtmlWebpackPlugin = require('html-webpack-plugin');


module.exports = {
    entry: [ "./src/index.ts", './src/worker.ts'],
    output: {
        libraryExport: "default",
        path: path.resolve(__dirname, './dist'),
        filename: "main.js",
        publicPath: "auto"
    },
    module: {

        rules: [
            {
                test: /\.(ts|js)$/,
                exclude: /node_modules/,
                use: [
                    {
                        loader: "babel-loader"
                    },
                    {
                        loader: "ts-loader",
                        options: {
                            allowTsInNodeModules: false
                        }
                    }
                ],
            },

            {
                test: /\.css$/i,
                use: ["style-loader", "css-loader", "postcss-loader"],
            }

        ],

    },

    plugins: [

        new HtmlWebpackPlugin({
            template: 'src/index.html'
        }),

        new CleanWebpackPlugin({
            cleanStaleWebpackAssets: false
        }),
        new CopyWebpackPlugin( {
            patterns: [
                { from: "src/*.js", to: path.basename('[name].js') },
                { from: "src/img/favicon.svg", to: "favicon.svg" },
                { from: "src/licenses", to: "licenses" },
                { from: "src/img/*.jpg", to: path.basename('[name].jpg') },
                { from: "src/img/*.webp", to: path.basename('[name].webp') },
                { from: "src/img/*.png", to: path.basename('[name].png') },
                { from: "src/legal.html", to: "legal.html" },
                { from: "THIRD_PARTY_NOTICES.md", to: "THIRD_PARTY_NOTICES.md" },
                { from: "LICENSE", to: "LICENSE" },
                { from: "src/weights/websr", to: "weights/websr" },
                { from: "src/weights/realesrgan", to: "weights/realesrgan" },
                { from: "src/weights/realesrgan-image", to: "weights/realesrgan-image" },
                { from: "node_modules/web-demuxer/dist/wasm-files/web-demuxer.wasm", to: "wasm-files/web-demuxer.wasm" },
            ]
        })

    ],
    resolve: {
        extensions: [".ts", ".tsx", ".js",  ".css"]
    },

    devServer: {
        static: {
            directory: path.join(__dirname, 'dist'),
        },
        compress: true,
        port: 8080,
        allowedHosts: "all",
    },
};


