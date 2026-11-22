// === THE OPTICAL GATE ===
// Ingests raw photon flux from the smartphone camera to detect volumetric blood flow (PPG).
// Uses the Red Channel average of the center of the frame.

export class OpticalGate {
    stream: MediaStream | null = null;
    track: MediaStreamTrack | null = null;

    canvas: OffscreenCanvas | HTMLCanvasElement;
    ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;

    private videoEl: HTMLVideoElement;
    isActive: boolean = false;

    private processingWidth = 64;
    private processingHeight = 64;
    private frameInterval = 1000 / 60;
    private lastFrameTime = 0;
    private rafId: number | null = null;

    private autoStopTimer: ReturnType<typeof setTimeout> | null = null;
    private readonly MAX_RUNTIME_MS = 45000;
    private onAutoStop: (() => void) | null = null;

    onSample: (val: number, time: number, redness: number) => void;

    constructor(onSample: (val: number, time: number, redness: number) => void, onAutoStop?: () => void) {
        this.onSample = onSample;
        if (onAutoStop) this.onAutoStop = onAutoStop;

        if (typeof OffscreenCanvas !== 'undefined') {
            this.canvas = new OffscreenCanvas(this.processingWidth, this.processingHeight);
        } else {
            this.canvas = document.createElement('canvas');
            this.canvas.width = this.processingWidth;
            this.canvas.height = this.processingHeight;
        }

        this.ctx = this.canvas.getContext('2d', { willReadFrequently: true }) as any;

        this.videoEl = document.createElement('video');
        this.videoEl.setAttribute('autoplay', '');
        this.videoEl.setAttribute('muted', '');
        this.videoEl.setAttribute('playsinline', '');
        this.videoEl.style.display = 'none';
        document.body.appendChild(this.videoEl);
    }

    async start() {
        if (this.isActive) return;

        try {
            this.stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment' },
                audio: false
            });

            this.videoEl.srcObject = this.stream;
            await this.videoEl.play();

            const tracks = this.stream.getVideoTracks();
            if (tracks.length > 0) {
                this.track = tracks[0];
                const capabilities = this.track.getCapabilities ? this.track.getCapabilities() : {};

                if ('torch' in capabilities || 'fillLightMode' in capabilities) {
                    try {
                        await this.track.applyConstraints({ advanced: [{ torch: true } as any] });
                    } catch (e) {
                        console.warn("Standard Torch activation failed.", e);
                    }
                } else {
                    try {
                        await this.track.applyConstraints({ advanced: [{ torch: true } as any] });
                    } catch {
                        // Ignore on unsupported hardware
                    }
                }
            }

            this.isActive = true;
            this.lastFrameTime = 0;
            this.rafId = requestAnimationFrame(this.processLoop);

            if (this.autoStopTimer) clearTimeout(this.autoStopTimer);
            this.autoStopTimer = setTimeout(() => {
                this.stop();
                if (this.onAutoStop) this.onAutoStop();
            }, this.MAX_RUNTIME_MS);

        } catch (e) {
            console.error("Optical Gate Access Denied.", e);
            throw e;
        }
    }

    async stop() {
        this.isActive = false;
        if (this.rafId !== null) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
        if (this.autoStopTimer) {
            clearTimeout(this.autoStopTimer);
            this.autoStopTimer = null;
        }

        this.videoEl.pause();
        this.videoEl.srcObject = null;

        if (this.track) {
            try {
                await this.track.applyConstraints({ advanced: [{ torch: false } as any] });
            } catch {
                // Ignore
            }
            this.track.stop();
            this.track = null;
        }
        if (this.stream) {
            this.stream.getTracks().forEach(t => t.stop());
            this.stream = null;
        }
    }

    destroy() {
        this.stop();
        if (this.videoEl.parentNode) {
            this.videoEl.parentNode.removeChild(this.videoEl);
        }
    }

    private processLoop = () => {
        if (!this.isActive || !this.ctx) return;

        const now = performance.now();
        if (now - this.lastFrameTime >= this.frameInterval) {
            if (this.videoEl.readyState >= 2) {
                this.ctx.drawImage(this.videoEl, 0, 0, this.processingWidth, this.processingHeight);

                const cx = this.processingWidth / 2;
                const cy = this.processingHeight / 2;
                const imgData = this.ctx.getImageData(cx - 2, cy - 2, 4, 4);
                const data = imgData.data;

                let sumRed = 0;
                let sumGreen = 0;
                let sumBlue = 0;
                let count = 0;

                for (let i = 0; i < data.length; i += 4) {
                    sumRed += data[i];
                    sumGreen += data[i + 1];
                    sumBlue += data[i + 2];
                    count++;
                }

                const avgRed = sumRed / count;
                const avgGreen = sumGreen / count;
                const avgBlue = sumBlue / count;
                const total = avgRed + avgGreen + avgBlue || 1;
                const redness = avgRed / total;

                this.onSample(avgRed, Date.now(), redness);
                this.lastFrameTime = now;
            }
        }

        if (this.isActive) {
            this.rafId = requestAnimationFrame(this.processLoop);
        }
    };
}