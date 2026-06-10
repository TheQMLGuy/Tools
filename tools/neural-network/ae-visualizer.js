/**
 * Autoencoder Visualizers
 * Latent space scatter, input-vs-reconstruction display, and architecture diagram
 */

// ============================================
// LATENT SPACE VISUALIZER
// 2D scatter of encoded dataset samples, colored by class
// ============================================

class LatentSpaceVisualizer {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        if (!this.canvas) return;

        this.ctx = this.canvas.getContext('2d');

        this.points = [];      // { x, y, label }
        this.highlight = null; // { x, y } for the currently drawn input

        this.classColors = ['#6366f1', '#10b981', '#f59e0b', '#ef4444'];
        this.classNames = [];

        this.colors = {
            grid: 'rgba(255, 255, 255, 0.05)',
            axis: 'rgba(255, 255, 255, 0.15)',
            text: '#606070',
            highlight: '#fff'
        };

        this.setupResize();
    }

    setupResize() {
        if (!this.canvas) return;
        const resizeObserver = new ResizeObserver(() => this.resize());
        resizeObserver.observe(this.canvas.parentElement);
    }

    resize() {
        if (!this.canvas) return;

        const rect = this.canvas.parentElement.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;

        this.canvas.width = Math.max(rect.width, 100) * dpr;
        this.canvas.height = Math.max(rect.height, 100) * dpr;
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        this.width = Math.max(rect.width, 100);
        this.height = Math.max(rect.height, 100);

        this.render();
    }

    setClassNames(classNames) {
        this.classNames = classNames || [];
    }

    setData(points, highlight = null) {
        this.points = points;
        this.highlight = highlight;
    }

    render() {
        if (!this.ctx || !this.width || !this.height) return;

        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.width, this.height);

        if (this.points.length === 0) {
            ctx.fillStyle = this.colors.text;
            ctx.font = '12px Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('Train to see the latent space', this.width / 2, this.height / 2);
            return;
        }

        // Auto-scale to point extents (include highlight)
        const all = this.highlight ? [...this.points, this.highlight] : this.points;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const p of all) {
            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.y > maxY) maxY = p.y;
        }
        const padX = Math.max(0.1, (maxX - minX) * 0.1);
        const padY = Math.max(0.1, (maxY - minY) * 0.1);
        minX -= padX; maxX += padX;
        minY -= padY; maxY += padY;

        const padding = 30;
        const plotW = this.width - padding * 2;
        const plotH = this.height - padding * 2;

        const toX = (x) => padding + ((x - minX) / (maxX - minX)) * plotW;
        const toY = (y) => padding + (1 - (y - minY) / (maxY - minY)) * plotH;

        // Grid
        ctx.strokeStyle = this.colors.grid;
        ctx.lineWidth = 1;
        for (let i = 0; i <= 4; i++) {
            const gx = padding + (i / 4) * plotW;
            const gy = padding + (i / 4) * plotH;
            ctx.beginPath();
            ctx.moveTo(gx, padding);
            ctx.lineTo(gx, padding + plotH);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(padding, gy);
            ctx.lineTo(padding + plotW, gy);
            ctx.stroke();
        }

        // Axis labels
        ctx.fillStyle = this.colors.text;
        ctx.font = '9px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('z₁', this.width / 2, this.height - 8);
        ctx.save();
        ctx.translate(10, this.height / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText('z₂', 0, 0);
        ctx.restore();

        // Dataset points
        for (const p of this.points) {
            ctx.fillStyle = this.classColors[p.label % this.classColors.length];
            ctx.globalAlpha = 0.8;
            ctx.beginPath();
            ctx.arc(toX(p.x), toY(p.y), 4, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalAlpha = 1;

        // Highlight current drawn input
        if (this.highlight) {
            const hx = toX(this.highlight.x);
            const hy = toY(this.highlight.y);
            ctx.strokeStyle = this.colors.highlight;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(hx, hy, 7, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(hx - 10, hy);
            ctx.lineTo(hx + 10, hy);
            ctx.moveTo(hx, hy - 10);
            ctx.lineTo(hx, hy + 10);
            ctx.stroke();
        }

        // Legend
        if (this.classNames.length > 0) {
            ctx.font = '9px Inter, sans-serif';
            ctx.textAlign = 'left';
            let lx = padding;
            for (let c = 0; c < this.classNames.length; c++) {
                ctx.fillStyle = this.classColors[c % this.classColors.length];
                ctx.beginPath();
                ctx.arc(lx + 4, 12, 3.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = this.colors.text;
                ctx.fillText(this.classNames[c], lx + 11, 15);
                lx += 14 + ctx.measureText(this.classNames[c]).width + 10;
            }
        }
    }
}

// ============================================
// RECONSTRUCTION VISUALIZER
// Side-by-side 8x8 heatmaps: input vs reconstruction
// ============================================

class ReconstructionVisualizer {
    constructor(canvasId, gridSize = 8) {
        this.canvas = document.getElementById(canvasId);
        if (!this.canvas) return;

        this.ctx = this.canvas.getContext('2d');
        this.gridSize = gridSize;

        this.input = null;
        this.recon = null;

        this.setupResize();
    }

    setupResize() {
        if (!this.canvas) return;
        const resizeObserver = new ResizeObserver(() => this.resize());
        resizeObserver.observe(this.canvas.parentElement);
    }

    resize() {
        if (!this.canvas) return;

        const rect = this.canvas.parentElement.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;

        this.canvas.width = Math.max(rect.width, 100) * dpr;
        this.canvas.height = Math.max(rect.height, 80) * dpr;
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        this.width = Math.max(rect.width, 100);
        this.height = Math.max(rect.height, 80);

        this.render();
    }

    setData(inputVector, reconVector) {
        this.input = inputVector;
        this.recon = reconVector;
    }

    render() {
        if (!this.ctx || !this.width || !this.height) return;

        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.width, this.height);

        if (!this.input || !this.recon) {
            ctx.fillStyle = '#606070';
            ctx.font = '11px Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('Draw a pattern to reconstruct', this.width / 2, this.height / 2);
            return;
        }

        const labelH = 16;
        const gap = 20;
        const cell = Math.min(
            (this.width - gap - 20) / (this.gridSize * 2),
            (this.height - labelH - 10) / this.gridSize
        );
        const gridW = cell * this.gridSize;
        const startX = (this.width - gridW * 2 - gap) / 2;
        const startY = labelH + 5;

        this.drawGrid(this.input, startX, startY, cell, 'Input');
        this.drawGrid(this.recon, startX + gridW + gap, startY, cell, 'Reconstruction');
    }

    drawGrid(vector, x0, y0, cell, label) {
        const ctx = this.ctx;
        const n = this.gridSize;

        ctx.fillStyle = '#a0a0b0';
        ctx.font = '9px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(label, x0 + (cell * n) / 2, y0 - 5);

        for (let i = 0; i < n; i++) {
            for (let j = 0; j < n; j++) {
                const val = Math.max(0, Math.min(1, vector[i * n + j]));
                ctx.fillStyle = `rgb(${Math.round(val * 99)}, ${Math.round(val * 102)}, ${Math.round(val * 241)})`;
                ctx.fillRect(x0 + j * cell, y0 + i * cell, cell - 1, cell - 1);
            }
        }

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x0 - 0.5, y0 - 0.5, cell * n, cell * n);
    }
}

// ============================================
// AUTOENCODER NETWORK VISUALIZER
// Static hourglass architecture diagram
// ============================================

class AENetworkVisualizer {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        if (!this.canvas) return;

        this.ctx = this.canvas.getContext('2d');
        this.network = null;

        this.colors = {
            encoder: '#6366f1',
            latent: '#f59e0b',
            decoder: '#10b981',
            text: '#fff',
            muted: '#a0a0b0'
        };

        this.setupResize();
    }

    setupResize() {
        if (!this.canvas) return;
        const resizeObserver = new ResizeObserver(() => this.resize());
        resizeObserver.observe(this.canvas.parentElement);
    }

    resize() {
        if (!this.canvas) return;

        const rect = this.canvas.parentElement.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;

        this.canvas.width = Math.max(rect.width, 200) * dpr;
        this.canvas.height = Math.max(rect.height, 120) * dpr;
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        this.width = Math.max(rect.width, 200);
        this.height = Math.max(rect.height, 120);

        this.render();
    }

    setNetwork(network) {
        this.network = network;
    }

    render() {
        if (!this.ctx || !this.width || !this.height) return;

        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.width, this.height);

        const layers = this.network
            ? [this.network.inputDim, this.network.hiddenSize, this.network.latentDim, this.network.hiddenSize, this.network.inputDim]
            : [64, 16, 2, 16, 64];

        const centerY = this.height / 2;
        const maxBarH = Math.min(this.height - 50, 120);
        const minBarH = 14;
        const barW = 22;
        const gap = (this.width - 60 - layers.length * barW) / (layers.length - 1);
        const startX = 30;

        const maxSize = Math.max(...layers);

        const barColors = [
            this.colors.encoder, this.colors.encoder,
            this.colors.latent,
            this.colors.decoder, this.colors.decoder
        ];

        let prev = null;
        for (let i = 0; i < layers.length; i++) {
            const h = minBarH + (layers[i] / maxSize) * (maxBarH - minBarH);
            const x = startX + i * (barW + gap);
            const y = centerY - h / 2;

            // Trapezoid connecting consecutive layers
            if (prev) {
                ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
                ctx.beginPath();
                ctx.moveTo(prev.x + barW, prev.y);
                ctx.lineTo(x, y);
                ctx.lineTo(x, y + h);
                ctx.lineTo(prev.x + barW, prev.y + prev.h);
                ctx.closePath();
                ctx.fill();
            }

            ctx.fillStyle = barColors[i];
            ctx.fillRect(x, y, barW, h);

            ctx.fillStyle = this.colors.text;
            ctx.font = '9px Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'alphabetic';
            ctx.fillText(String(layers[i]), x + barW / 2, y - 5);

            prev = { x, y, h };
        }

        // Section labels
        ctx.fillStyle = this.colors.muted;
        ctx.font = '10px Inter, sans-serif';
        const enc = startX + (barW + gap) * 0.5 + barW / 2;
        const lat = startX + (barW + gap) * 2 + barW / 2;
        const dec = startX + (barW + gap) * 3.5 + barW / 2;
        ctx.fillText('Encoder', enc, this.height - 8);
        ctx.fillText('Latent', lat, this.height - 8);
        ctx.fillText('Decoder', dec, this.height - 8);
    }
}

// Export
window.LatentSpaceVisualizer = LatentSpaceVisualizer;
window.ReconstructionVisualizer = ReconstructionVisualizer;
window.AENetworkVisualizer = AENetworkVisualizer;
