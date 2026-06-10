/**
 * GRU Visualizers
 * Gate visualization and unfolded network diagram for GRU networks
 */

// ============================================
// GRU SEQUENCE VISUALIZER
// ============================================

class GRUSequenceVisualizer extends RNNSequenceVisualizer {
    constructor(canvasId) {
        super(canvasId);
    }
}

// ============================================
// GRU GATE VISUALIZER
// Shows update and reset gate activations
// ============================================

class GRUGateVisualizer {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        if (!this.canvas) return;

        this.ctx = this.canvas.getContext('2d');
        this.network = null;

        this.colors = {
            update: '#10b981',   // Green
            reset: '#ef4444',    // Red
            text: '#a0a0b0',
            bg: 'rgba(255, 255, 255, 0.05)'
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
        this.canvas.height = Math.max(rect.height, 80) * dpr;
        this.ctx.scale(dpr, dpr);

        this.width = Math.max(rect.width, 100);
        this.height = Math.max(rect.height, 80);

        this.render();
    }

    setNetwork(network) {
        this.network = network;
    }

    render() {
        if (!this.ctx || !this.width || !this.height) return;

        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.width, this.height);

        if (!this.network || !this.network.lastGates || this.network.lastGates.length === 0) {
            this.drawPlaceholder();
            return;
        }

        this.drawGateBars();
    }

    drawPlaceholder() {
        const ctx = this.ctx;
        ctx.fillStyle = '#606070';
        ctx.font = '11px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Gate Activations', this.width / 2, this.height / 2);
    }

    drawGateBars() {
        const ctx = this.ctx;
        const padding = 20;
        const barHeight = 12;
        const gapY = 8;

        // Get latest gate activations
        const gates = this.network.lastGates;
        const lastGate = gates[gates.length - 1];

        // Calculate average gate values
        const avgUpdate = lastGate.z.reduce((a, b) => a + b, 0) / lastGate.z.length;
        const avgReset = lastGate.r.reduce((a, b) => a + b, 0) / lastGate.r.length;

        const barWidth = this.width - padding * 2;
        let y = padding;

        // Update gate
        ctx.fillStyle = this.colors.text;
        ctx.font = '9px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('Update (z)', padding, y);
        y += 12;
        ctx.fillStyle = this.colors.bg;
        ctx.fillRect(padding, y, barWidth, barHeight);
        ctx.fillStyle = this.colors.update;
        ctx.fillRect(padding, y, barWidth * avgUpdate, barHeight);
        ctx.fillStyle = '#fff';
        ctx.font = '8px Inter, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText((avgUpdate * 100).toFixed(0) + '%', this.width - padding, y + 10);
        y += barHeight + gapY;

        // Reset gate
        ctx.textAlign = 'left';
        ctx.fillStyle = this.colors.text;
        ctx.font = '9px Inter, sans-serif';
        ctx.fillText('Reset (r)', padding, y);
        y += 12;
        ctx.fillStyle = this.colors.bg;
        ctx.fillRect(padding, y, barWidth, barHeight);
        ctx.fillStyle = this.colors.reset;
        ctx.fillRect(padding, y, barWidth * avgReset, barHeight);
        ctx.fillStyle = '#fff';
        ctx.font = '8px Inter, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText((avgReset * 100).toFixed(0) + '%', this.width - padding, y + 10);
    }
}

// ============================================
// GRU NETWORK VISUALIZER
// Shows the GRU cell unfolded over three timesteps
// ============================================

class GRUNetworkVisualizer {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        if (!this.canvas) return;

        this.ctx = this.canvas.getContext('2d');
        this.network = null;

        this.colors = {
            update: '#10b981',
            reset: '#ef4444',
            hidden: '#8b5cf6',
            cellBox: 'rgba(255, 255, 255, 0.08)',
            cellBorder: 'rgba(255, 255, 255, 0.2)',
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
        this.canvas.height = Math.max(rect.height, 150) * dpr;
        this.ctx.scale(dpr, dpr);

        this.width = Math.max(rect.width, 200);
        this.height = Math.max(rect.height, 150);

        this.render();
    }

    setNetwork(network) {
        this.network = network;
    }

    render() {
        if (!this.ctx || !this.width || !this.height) return;

        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.width, this.height);

        this.drawUnfoldedCells();
    }

    drawUnfoldedCells() {
        const ctx = this.ctx;
        const steps = 3;
        const labels = ['t-1', 't', 't+1'];

        const cellW = Math.min(90, (this.width - 60) / steps - 20);
        const cellH = Math.min(70, this.height - 90);
        const totalW = steps * cellW + (steps - 1) * 40;
        const startX = (this.width - totalW) / 2;
        const cellY = this.height / 2 - cellH / 2;

        for (let s = 0; s < steps; s++) {
            const x = startX + s * (cellW + 40);

            // Cell body
            ctx.fillStyle = this.colors.cellBox;
            ctx.strokeStyle = this.colors.cellBorder;
            ctx.lineWidth = 1;
            ctx.fillRect(x, cellY, cellW, cellH);
            ctx.strokeRect(x, cellY, cellW, cellH);

            // Gate boxes inside the cell
            const gateW = cellW / 2 - 12;
            const gateH = 18;
            const gateY = cellY + cellH / 2 - gateH / 2;

            ctx.fillStyle = this.colors.update;
            ctx.fillRect(x + 8, gateY, gateW, gateH);
            ctx.fillStyle = this.colors.reset;
            ctx.fillRect(x + cellW / 2 + 4, gateY, gateW, gateH);

            ctx.fillStyle = '#fff';
            ctx.font = 'bold 10px Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('z', x + 8 + gateW / 2, gateY + gateH / 2);
            ctx.fillText('r', x + cellW / 2 + 4 + gateW / 2, gateY + gateH / 2);

            // Cell title
            ctx.fillStyle = this.colors.muted;
            ctx.font = '9px Inter, sans-serif';
            ctx.fillText('GRU', x + cellW / 2, cellY + 10);

            // Input arrow (from below)
            ctx.strokeStyle = this.colors.muted;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x + cellW / 2, cellY + cellH + 25);
            ctx.lineTo(x + cellW / 2, cellY + cellH);
            ctx.stroke();
            this.drawArrowhead(x + cellW / 2, cellY + cellH, 0, -1);

            ctx.fillStyle = this.colors.muted;
            ctx.font = '10px Inter, sans-serif';
            ctx.fillText(`x_${labels[s]}`, x + cellW / 2, cellY + cellH + 35);

            // Output arrow (to above)
            ctx.beginPath();
            ctx.moveTo(x + cellW / 2, cellY);
            ctx.lineTo(x + cellW / 2, cellY - 25);
            ctx.stroke();
            this.drawArrowhead(x + cellW / 2, cellY - 25, 0, -1);

            ctx.fillText(`y_${labels[s]}`, x + cellW / 2, cellY - 35);

            // Hidden state arrow to next cell
            if (s < steps - 1) {
                const hx0 = x + cellW;
                const hx1 = x + cellW + 40;
                const hy = cellY + cellH / 2;

                ctx.strokeStyle = this.colors.hidden;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(hx0, hy);
                ctx.lineTo(hx1, hy);
                ctx.stroke();
                this.drawArrowhead(hx1, hy, 1, 0, this.colors.hidden);

                ctx.fillStyle = this.colors.hidden;
                ctx.font = '9px Inter, sans-serif';
                ctx.fillText('h', (hx0 + hx1) / 2, hy - 8);
            }
        }

        // Incoming hidden state on the left
        const hy = cellY + cellH / 2;
        ctx.strokeStyle = this.colors.hidden;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(startX - 30, hy);
        ctx.lineTo(startX, hy);
        ctx.stroke();
        this.drawArrowhead(startX, hy, 1, 0, this.colors.hidden);

        ctx.fillStyle = this.colors.hidden;
        ctx.font = '9px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('h₀', startX - 38, hy);
    }

    drawArrowhead(x, y, dx, dy, color = this.colors.muted) {
        const ctx = this.ctx;
        const size = 5;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - dx * size - dy * size, y - dy * size - dx * size);
        ctx.lineTo(x - dx * size + dy * size, y - dy * size + dx * size);
        ctx.closePath();
        ctx.fill();
    }
}

// Export
window.GRUSequenceVisualizer = GRUSequenceVisualizer;
window.GRUGateVisualizer = GRUGateVisualizer;
window.GRUNetworkVisualizer = GRUNetworkVisualizer;
