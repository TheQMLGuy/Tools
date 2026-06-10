/**
 * GAN Visualizers
 * Real-vs-generated distribution plot with discriminator heatmap,
 * and a generator/discriminator flow diagram
 */

// ============================================
// GAN DISTRIBUTION VISUALIZER
// 2D plot: discriminator decision heatmap + real and generated points
// ============================================

class GANDistributionVisualizer {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        if (!this.canvas) return;

        this.ctx = this.canvas.getContext('2d');
        this.network = null;

        this.realPoints = [];
        this.fakePoints = [];

        // Plot domain
        this.domain = 1.3;

        this.colors = {
            real: '#6366f1',
            fake: '#f59e0b',
            grid: 'rgba(255, 255, 255, 0.06)',
            text: '#606070'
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

    setNetwork(network) {
        this.network = network;
    }

    setData(realPoints, fakePoints) {
        this.realPoints = realPoints || [];
        this.fakePoints = fakePoints || [];
    }

    toX(x) { return ((x + this.domain) / (2 * this.domain)) * this.width; }
    toY(y) { return (1 - (y + this.domain) / (2 * this.domain)) * this.height; }

    render() {
        if (!this.ctx || !this.width || !this.height) return;

        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.width, this.height);

        this.drawHeatmap();
        this.drawGrid();
        this.drawPoints();
        this.drawLegend();
    }

    // Discriminator score over a coarse grid: blue = "real", red = "fake"
    drawHeatmap() {
        if (!this.network) return;

        const ctx = this.ctx;
        const res = 30;
        const cellW = this.width / res;
        const cellH = this.height / res;

        for (let i = 0; i < res; i++) {
            for (let j = 0; j < res; j++) {
                const x = -this.domain + ((i + 0.5) / res) * 2 * this.domain;
                const y = this.domain - ((j + 0.5) / res) * 2 * this.domain;

                const score = Math.max(0, Math.min(1, this.network.score([x, y])));

                if (score > 0.5) {
                    ctx.fillStyle = `rgba(99, 102, 241, ${(score - 0.5) * 0.5})`;
                } else {
                    ctx.fillStyle = `rgba(239, 68, 68, ${(0.5 - score) * 0.5})`;
                }
                ctx.fillRect(i * cellW, j * cellH, cellW + 1, cellH + 1);
            }
        }
    }

    drawGrid() {
        const ctx = this.ctx;
        ctx.strokeStyle = this.colors.grid;
        ctx.lineWidth = 1;
        for (let i = 0; i <= 4; i++) {
            const gx = (i / 4) * this.width;
            const gy = (i / 4) * this.height;
            ctx.beginPath();
            ctx.moveTo(gx, 0);
            ctx.lineTo(gx, this.height);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(0, gy);
            ctx.lineTo(this.width, gy);
            ctx.stroke();
        }
    }

    drawPoints() {
        const ctx = this.ctx;

        ctx.fillStyle = this.colors.real;
        for (const p of this.realPoints) {
            ctx.globalAlpha = 0.85;
            ctx.beginPath();
            ctx.arc(this.toX(p[0]), this.toY(p[1]), 3, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.fillStyle = this.colors.fake;
        for (const p of this.fakePoints) {
            ctx.globalAlpha = 0.85;
            ctx.beginPath();
            ctx.arc(this.toX(p[0]), this.toY(p[1]), 3, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalAlpha = 1;
    }

    drawLegend() {
        const ctx = this.ctx;
        ctx.font = '10px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';

        ctx.fillStyle = this.colors.real;
        ctx.beginPath();
        ctx.arc(12, 14, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#a0a0b0';
        ctx.fillText('Real', 20, 14);

        ctx.fillStyle = this.colors.fake;
        ctx.beginPath();
        ctx.arc(60, 14, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#a0a0b0';
        ctx.fillText('Generated', 68, 14);
    }
}

// ============================================
// GAN NETWORK VISUALIZER
// Static flow diagram: z -> Generator -> fake/real -> Discriminator -> score
// ============================================

class GANNetworkVisualizer {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        if (!this.canvas) return;

        this.ctx = this.canvas.getContext('2d');
        this.network = null;

        this.colors = {
            generator: '#f59e0b',
            discriminator: '#6366f1',
            real: '#10b981',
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
        this.canvas.height = Math.max(rect.height, 140) * dpr;
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        this.width = Math.max(rect.width, 200);
        this.height = Math.max(rect.height, 140);

        this.render();
    }

    setNetwork(network) {
        this.network = network;
    }

    render() {
        if (!this.ctx || !this.width || !this.height) return;

        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.width, this.height);

        const boxW = Math.min(90, this.width * 0.28);
        const boxH = 30;
        const midY = this.height / 2;
        const topY = midY - 28;
        const botY = midY + 28;

        const gX = this.width * 0.28;
        const dX = this.width * 0.68;

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Noise input
        ctx.fillStyle = this.colors.muted;
        ctx.font = '11px Inter, sans-serif';
        ctx.fillText('z ~ N(0,1)', 35, topY);

        // Generator box
        ctx.fillStyle = this.colors.generator;
        ctx.fillRect(gX - boxW / 2, topY - boxH / 2, boxW, boxH);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 11px Inter, sans-serif';
        ctx.fillText('Generator', gX, topY);

        // Real data label
        ctx.fillStyle = this.colors.real;
        ctx.font = '11px Inter, sans-serif';
        ctx.fillText('Real data', gX, botY);

        // Discriminator box
        ctx.fillStyle = this.colors.discriminator;
        ctx.fillRect(dX - boxW / 2, midY - boxH / 2, boxW, boxH);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 11px Inter, sans-serif';
        ctx.fillText('Discriminator', dX, midY);

        // Arrows
        ctx.strokeStyle = this.colors.muted;
        ctx.lineWidth = 1.5;

        // z -> G
        this.arrow(62, topY, gX - boxW / 2 - 4, topY);
        // G -> D (fake)
        this.arrow(gX + boxW / 2 + 2, topY, dX - boxW / 2 - 4, midY - 8);
        // real -> D
        this.arrow(gX + boxW / 2 - 18, botY, dX - boxW / 2 - 4, midY + 8);
        // D -> score
        this.arrow(dX + boxW / 2 + 2, midY, this.width - 50, midY);

        ctx.fillStyle = this.colors.muted;
        ctx.font = '10px Inter, sans-serif';
        ctx.fillText('fake', (gX + dX) / 2, topY - 10);
        ctx.fillText('real / fake?', this.width - 28, midY - 12);
        ctx.fillText('0 … 1', this.width - 28, midY + 4);
    }

    arrow(x0, y0, x1, y1) {
        const ctx = this.ctx;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        const angle = Math.atan2(y1 - y0, x1 - x0);
        const size = 5;
        ctx.fillStyle = ctx.strokeStyle;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 - size * Math.cos(angle - 0.4), y1 - size * Math.sin(angle - 0.4));
        ctx.lineTo(x1 - size * Math.cos(angle + 0.4), y1 - size * Math.sin(angle + 0.4));
        ctx.closePath();
        ctx.fill();
    }
}

// Export
window.GANDistributionVisualizer = GANDistributionVisualizer;
window.GANNetworkVisualizer = GANNetworkVisualizer;
