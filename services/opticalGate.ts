// === THE OPTICAL GATE ===
// Ingests raw photon flux from the smartphone camera to detect volumetric blood flow (PPG).
// Uses the Red Channel average of the center of the frame.

export interface OpticalRoiSample {
    invertedPpg: number;
    redness: number;
    avgRed: number;
}

/**
 * Extracts Beer-Lambert inverted PPG intensity and red-channel ratio from a
 * 32x32 center RGBA image buffer. Safe to unit-test without DOM <video>.
 */
export function extractOpticalRoiPpg(rgbaData: ArrayLike<number>): OpticalRoiSample {
    let sumRed = 0;
    let sumGreen = 0;
    let sumBlue = 0;
    let count = 0;

    for (let i = 0; i + 3 < rgbaData.length; i += 4) {
        const r = rgbaData[i];
        const g = rgbaData[i + 1];
        const b = rgbaData[i + 2];
        if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) continue;
        sumRed += Math.max(0, Math.min(255, r));
        sumGreen += Math.max(0, Math.min(255, g));
        sumBlue += Math.max(0, Math.min(255, b));
        count++;
    }

    const avgRed = count > 0 ? sumRed / count : 0;
    const avgGreen = count > 0 ? sumGreen / count : 0;
    const avgBlue = count > 0 ? sumBlue / count : 0;
    const total = avgRed + avgGreen + avgBlue || 1;
    const redness = avgRed / total;

    // Beer-Lambert inversion: arterial systolic blood volume increases optical absorption,
    // lowering transmitted/reflected red intensity; invert so systolic peaks point upward.
    // Preserve low-DC lens-uncovered gate (<10 raw red maps near 0).
    const invertedPpg = avgRed < 10 ? avgRed : Math.max(0.1, 255 - avgRed);
    return { invertedPpg, redness, avgRed };
}

export class OpticalGate {
    stream: MediaStream | null = null;
    track: MediaStreamTrack | null = null;

    canvas: OffscreenCanvas | HTMLCanvasElement;
    ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;

    private videoEl: HTMLVideoElement;
    isActive: boolean = false;

    private processingWidth = 64;
    private processingHeight = 64;
    private lastVideoTime = -1;
    private rafId: number | null = null;
    private rvfcId: number | null = null;

    private autoStopTimer: ReturnType<typeof setTimeout> | null = null;
    private readonly MAX_RUNTIME_MS = 45000;
    private onAutoStop: (() => void) | null = null;
    private startToken = 0;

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
        const token = ++this.startToken;
        let acquiredStream: MediaStream | null = null;

        try {
            acquiredStream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment', frameRate: { ideal: 60, min: 24 } },
                audio: false
            });
            if (token !== this.startToken) {
                acquiredStream.getTracks().forEach(t => t.stop());
                return;
            }
            this.stream = acquiredStream;

            this.videoEl.srcObject = this.stream;
            await this.videoEl.play();
            if (token !== this.startToken) {
                await this.stop();
                return;
            }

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
            if (token !== this.startToken) {
                await this.stop();
                return;
            }

            this.isActive = true;
            this.lastVideoTime = -1;
            this.scheduleNextFrame();

            if (this.autoStopTimer) clearTimeout(this.autoStopTimer);
            this.autoStopTimer = setTimeout(() => {
                this.stop();
                if (this.onAutoStop) this.onAutoStop();
            }, this.MAX_RUNTIME_MS);

        } catch (e) {
            if (acquiredStream) {
                acquiredStream.getTracks().forEach(t => t.stop());
            }
            if (this.stream) {
                this.stream.getTracks().forEach(t => t.stop());
            }
            this.videoEl.srcObject = null;
            this.stream = null;
            this.track = null;
            this.isActive = false;
            console.error("Optical Gate Access Denied.", e);
            throw e;
        }
    }

    async stop() {
        this.startToken++;
        this.isActive = false;
        if (this.rafId !== null) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
        const vidAny = this.videoEl as any;
        if (this.rvfcId !== null && typeof vidAny.cancelVideoFrameCallback === 'function') {
            try {
                vidAny.cancelVideoFrameCallback(this.rvfcId);
            } catch {
                // Ignore
            }
            this.rvfcId = null;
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

    private scheduleNextFrame() {
        if (!this.isActive) return;
        const vidAny = this.videoEl as any;
        if (typeof vidAny.requestVideoFrameCallback === 'function') {
            this.rvfcId = vidAny.requestVideoFrameCallback((_now: number, meta?: { mediaTime?: number }) => {
                this.rvfcId = null;
                this.sampleCurrentFrame(meta?.mediaTime);
                this.scheduleNextFrame();
            });
        } else {
            this.rafId = requestAnimationFrame(() => {
                this.rafId = null;
                this.sampleCurrentFrame();
                this.scheduleNextFrame();
            });
        }
    }

    private sampleCurrentFrame(mediaTime?: number) {
        if (!this.isActive || !this.ctx || this.videoEl.readyState < 2) return;

        // Deduplicate repeated video frames when display refresh (60-120 Hz) exceeds camera fps (30 fps)
        const frameTime = typeof mediaTime === 'number' ? mediaTime : this.videoEl.currentTime;
        if (frameTime > 0 && frameTime === this.lastVideoTime) return;
        this.lastVideoTime = frameTime;

        this.ctx.drawImage(this.videoEl, 0, 0, this.processingWidth, this.processingHeight);

        // 32x32 center ROI (1024 pixels vs 16) raises shot-noise SNR by 8x
        const roiSize = 32;
        const rx = Math.floor((this.processingWidth - roiSize) / 2);
        const ry = Math.floor((this.processingHeight - roiSize) / 2);
        const imgData = this.ctx.getImageData(rx, ry, roiSize, roiSize);
        const { invertedPpg, redness } = extractOpticalRoiPpg(imgData.data);
        this.onSample(invertedPpg, Date.now(), redness);
    }
}