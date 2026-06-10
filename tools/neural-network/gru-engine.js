/**
 * GRU (Gated Recurrent Unit) Engine
 * Implementation with update and reset gates, analytic BPTT
 */

// ============================================
// GRU CELL - Core computation unit with gates
// ============================================

class GRUCell {
    constructor(inputSize, hiddenSize, outputSize) {
        this.inputSize = inputSize;
        this.hiddenSize = hiddenSize;
        this.outputSize = outputSize;

        const combinedSize = inputSize + hiddenSize;

        // Gate weights over [x, h_prev]: update (z), reset (r), candidate (h~)
        this.W_z = this.initMatrix(hiddenSize, combinedSize);
        this.W_r = this.initMatrix(hiddenSize, combinedSize);
        this.W_h = this.initMatrix(hiddenSize, combinedSize);

        // Gate biases
        this.b_z = new Array(hiddenSize).fill(0).map(() => Math.random() * 0.1);
        this.b_r = new Array(hiddenSize).fill(0).map(() => Math.random() * 0.1);
        this.b_h = new Array(hiddenSize).fill(0).map(() => Math.random() * 0.1);

        // Output layer weights
        this.W_y = this.initMatrix(outputSize, hiddenSize);
        this.b_y = new Array(outputSize).fill(0).map(() => Math.random() * 0.1);
    }

    initMatrix(rows, cols) {
        const limit = Math.sqrt(6 / (rows + cols));
        const matrix = [];
        for (let i = 0; i < rows; i++) {
            const row = [];
            for (let j = 0; j < cols; j++) {
                row.push((Math.random() * 2 - 1) * limit);
            }
            matrix.push(row);
        }
        return matrix;
    }

    sigmoid(x) {
        return 1 / (1 + Math.exp(-Math.max(-500, Math.min(500, x))));
    }

    tanh(x) {
        return Math.tanh(x);
    }

    // Forward pass for single timestep
    forward(x, h_prev) {
        // Concatenate input and previous hidden state
        const combined = [...x, ...h_prev];

        // Update gate: how much of the candidate replaces the old state
        const z = new Array(this.hiddenSize);
        for (let i = 0; i < this.hiddenSize; i++) {
            let sum = this.b_z[i];
            for (let j = 0; j < combined.length; j++) {
                sum += this.W_z[i][j] * combined[j];
            }
            z[i] = this.sigmoid(sum);
        }

        // Reset gate: how much of the old state feeds the candidate
        const r = new Array(this.hiddenSize);
        for (let i = 0; i < this.hiddenSize; i++) {
            let sum = this.b_r[i];
            for (let j = 0; j < combined.length; j++) {
                sum += this.W_r[i][j] * combined[j];
            }
            r[i] = this.sigmoid(sum);
        }

        // Candidate hidden state over [x, r * h_prev]
        const combinedR = [...x];
        for (let i = 0; i < this.hiddenSize; i++) {
            combinedR.push(r[i] * h_prev[i]);
        }

        const hTilde = new Array(this.hiddenSize);
        for (let i = 0; i < this.hiddenSize; i++) {
            let sum = this.b_h[i];
            for (let j = 0; j < combinedR.length; j++) {
                sum += this.W_h[i][j] * combinedR[j];
            }
            hTilde[i] = this.tanh(sum);
        }

        // New hidden state: interpolate between old state and candidate
        const h = new Array(this.hiddenSize);
        for (let i = 0; i < this.hiddenSize; i++) {
            h[i] = (1 - z[i]) * h_prev[i] + z[i] * hTilde[i];
        }

        // Output
        const y = new Array(this.outputSize);
        for (let i = 0; i < this.outputSize; i++) {
            let sum = this.b_y[i];
            for (let j = 0; j < this.hiddenSize; j++) {
                sum += this.W_y[i][j] * h[j];
            }
            y[i] = sum;
        }

        return {
            h, y,
            gates: { z, r, hTilde },
            combined, combinedR
        };
    }

    getWeightStats() {
        let count = 0;
        const matrices = [this.W_z, this.W_r, this.W_h, this.W_y];
        for (const mat of matrices) {
            for (const row of mat) {
                count += row.length;
            }
        }
        return { count };
    }
}

// ============================================
// GRU NETWORK
// ============================================

class GRUNetwork {
    constructor(inputSize = 1, hiddenSize = 8, outputSize = 1, config = {}) {
        this.inputSize = inputSize;
        this.hiddenSize = hiddenSize;
        this.outputSize = outputSize;

        this.optimizerName = config.optimizerName || 'adam';
        this.learningRate = config.learningRate || 0.01;

        this.cell = new GRUCell(inputSize, hiddenSize, outputSize);

        // State
        this.hiddenState = new Array(hiddenSize).fill(0);

        // Optimizer
        this.optimizer = this.createOptimizer();

        // Training stats
        this.epoch = 0;
        this.lossHistory = [];

        // Cache for visualization
        this.lastOutputs = [];
        this.lastHiddenStates = [];
        this.lastGates = [];
        this.lastInputs = [];
        this.lastCombined = [];
        this.lastCombinedR = [];
    }

    createOptimizer() {
        const lr = this.learningRate;

        if (this.optimizerName === 'adam') {
            const beta1 = 0.9, beta2 = 0.999, epsilon = 1e-8;
            let t = 0;
            const moments = new Map();

            return {
                type: 'adam',
                incrementT: () => { t++; },
                update: (matrix, grad, key) => {
                    if (!moments.has(key)) {
                        moments.set(key, {
                            m: matrix.map(row => row.map(() => 0)),
                            v: matrix.map(row => row.map(() => 0))
                        });
                    }
                    const mom = moments.get(key);
                    const beta1Corr = 1 - Math.pow(beta1, t);
                    const beta2Corr = 1 - Math.pow(beta2, t);

                    for (let i = 0; i < matrix.length; i++) {
                        for (let j = 0; j < matrix[i].length; j++) {
                            mom.m[i][j] = beta1 * mom.m[i][j] + (1 - beta1) * grad[i][j];
                            mom.v[i][j] = beta2 * mom.v[i][j] + (1 - beta2) * grad[i][j] * grad[i][j];
                            const mHat = mom.m[i][j] / beta1Corr;
                            const vHat = mom.v[i][j] / beta2Corr;
                            matrix[i][j] -= lr * mHat / (Math.sqrt(vHat) + epsilon);
                        }
                    }
                },
                updateVector: (vec, grad, key) => {
                    if (!moments.has(key)) {
                        moments.set(key, { m: vec.map(() => 0), v: vec.map(() => 0) });
                    }
                    const mom = moments.get(key);
                    const beta1Corr = 1 - Math.pow(beta1, t);
                    const beta2Corr = 1 - Math.pow(beta2, t);

                    for (let i = 0; i < vec.length; i++) {
                        mom.m[i] = beta1 * mom.m[i] + (1 - beta1) * grad[i];
                        mom.v[i] = beta2 * mom.v[i] + (1 - beta2) * grad[i] * grad[i];
                        const mHat = mom.m[i] / beta1Corr;
                        const vHat = mom.v[i] / beta2Corr;
                        vec[i] -= lr * mHat / (Math.sqrt(vHat) + epsilon);
                    }
                }
            };
        }

        return {
            type: 'sgd',
            incrementT: () => { },
            update: (mat, grad) => {
                for (let i = 0; i < mat.length; i++) {
                    for (let j = 0; j < mat[i].length; j++) {
                        mat[i][j] -= lr * grad[i][j];
                    }
                }
            },
            updateVector: (vec, grad) => {
                for (let i = 0; i < vec.length; i++) {
                    vec[i] -= lr * grad[i];
                }
            }
        };
    }

    resetHiddenState() {
        this.hiddenState = new Array(this.hiddenSize).fill(0);
    }

    forward(sequence, resetState = true) {
        if (resetState) this.resetHiddenState();

        const outputs = [];
        const hiddenStates = [this.hiddenState.slice()];
        const allGates = [];
        const inputs = [];
        const allCombined = [];
        const allCombinedR = [];

        for (let t = 0; t < sequence.length; t++) {
            const x = Array.isArray(sequence[t]) ? sequence[t] : [sequence[t]];
            inputs.push(x);

            const result = this.cell.forward(x, this.hiddenState);

            this.hiddenState = result.h;

            outputs.push(result.y);
            hiddenStates.push(result.h.slice());
            allGates.push(result.gates);
            allCombined.push(result.combined);
            allCombinedR.push(result.combinedR);
        }

        this.lastOutputs = outputs;
        this.lastHiddenStates = hiddenStates;
        this.lastGates = allGates;
        this.lastInputs = inputs;
        this.lastCombined = allCombined;
        this.lastCombinedR = allCombinedR;

        return outputs;
    }

    // Analytic Backpropagation Through Time
    backward(sequence, targets) {
        if (this.lastOutputs.length === 0) {
            this.forward(sequence);
        }

        const T = sequence.length;
        const cell = this.cell;
        const H = this.hiddenSize;
        const I = this.inputSize;

        // Initialize gradients
        const gradW_z = cell.W_z.map(row => row.map(() => 0));
        const gradW_r = cell.W_r.map(row => row.map(() => 0));
        const gradW_h = cell.W_h.map(row => row.map(() => 0));
        const gradW_y = cell.W_y.map(row => row.map(() => 0));
        const gradB_z = new Array(H).fill(0);
        const gradB_r = new Array(H).fill(0);
        const gradB_h = new Array(H).fill(0);
        const gradB_y = new Array(this.outputSize).fill(0);

        let dh_next = new Array(H).fill(0);
        let totalLoss = 0;

        for (let t = T - 1; t >= 0; t--) {
            const h = this.lastHiddenStates[t + 1];
            const h_prev = this.lastHiddenStates[t];
            const { z, r, hTilde } = this.lastGates[t];
            const combined = this.lastCombined[t];   // [x, h_prev]
            const combinedR = this.lastCombinedR[t]; // [x, r*h_prev]
            const y = this.lastOutputs[t];

            const target = Array.isArray(targets[t]) ? targets[t] : [targets[t]];

            // Output error: dy = y - target (MSE derivative)
            const dy = new Array(this.outputSize);
            for (let i = 0; i < this.outputSize; i++) {
                dy[i] = y[i] - target[i];
                totalLoss += 0.5 * dy[i] * dy[i];
            }

            // Output layer gradients
            for (let i = 0; i < this.outputSize; i++) {
                gradB_y[i] += dy[i];
                for (let j = 0; j < H; j++) {
                    gradW_y[i][j] += dy[i] * h[j];
                }
            }

            // dh = W_y^T dy + dh_next
            const dh = new Array(H).fill(0);
            for (let i = 0; i < H; i++) {
                for (let j = 0; j < this.outputSize; j++) {
                    dh[i] += cell.W_y[j][i] * dy[j];
                }
                dh[i] += dh_next[i];
            }

            // Gate deltas (pre-activation):
            // h = (1-z)*h_prev + z*hTilde
            const dz = new Array(H);       // through sigmoid
            const dpreH = new Array(H);    // candidate through tanh
            for (let i = 0; i < H; i++) {
                dz[i] = dh[i] * (hTilde[i] - h_prev[i]) * z[i] * (1 - z[i]);
                dpreH[i] = dh[i] * z[i] * (1 - hTilde[i] * hTilde[i]);
            }

            // Candidate gradients over combinedR, plus d(r*h_prev) from W_h hidden columns
            const dRH = new Array(H).fill(0); // gradient w.r.t. (r * h_prev)
            for (let i = 0; i < H; i++) {
                gradB_h[i] += dpreH[i];
                for (let j = 0; j < combinedR.length; j++) {
                    gradW_h[i][j] += dpreH[i] * combinedR[j];
                }
            }
            for (let j = 0; j < H; j++) {
                for (let i = 0; i < H; i++) {
                    dRH[j] += cell.W_h[i][I + j] * dpreH[i];
                }
            }

            // Reset gate delta (pre-activation)
            const dr = new Array(H);
            for (let i = 0; i < H; i++) {
                dr[i] = dRH[i] * h_prev[i] * r[i] * (1 - r[i]);
            }

            // Update/reset gate gradients over combined
            for (let i = 0; i < H; i++) {
                gradB_z[i] += dz[i];
                gradB_r[i] += dr[i];
                for (let j = 0; j < combined.length; j++) {
                    gradW_z[i][j] += dz[i] * combined[j];
                    gradW_r[i][j] += dr[i] * combined[j];
                }
            }

            // dh_prev: direct path + candidate path + gate paths through hidden columns
            dh_next = new Array(H).fill(0);
            for (let i = 0; i < H; i++) {
                dh_next[i] = dh[i] * (1 - z[i]) + dRH[i] * r[i];
                for (let j = 0; j < H; j++) {
                    dh_next[i] += cell.W_z[j][I + i] * dz[j];
                    dh_next[i] += cell.W_r[j][I + i] * dr[j];
                }
            }
        }

        // Gradient clipping to prevent exploding gradients
        const clipValue = 5.0;
        this.clipGradients(gradW_z, clipValue);
        this.clipGradients(gradW_r, clipValue);
        this.clipGradients(gradW_h, clipValue);
        this.clipGradients(gradW_y, clipValue);
        this.clipVector(gradB_z, clipValue);
        this.clipVector(gradB_r, clipValue);
        this.clipVector(gradB_h, clipValue);
        this.clipVector(gradB_y, clipValue);

        return {
            totalLoss: totalLoss / T,
            gradW_z, gradW_r, gradW_h, gradW_y,
            gradB_z, gradB_r, gradB_h, gradB_y
        };
    }

    clipGradients(matrix, clipValue) {
        for (let i = 0; i < matrix.length; i++) {
            for (let j = 0; j < matrix[i].length; j++) {
                matrix[i][j] = Math.max(-clipValue, Math.min(clipValue, matrix[i][j]));
            }
        }
    }

    clipVector(vec, clipValue) {
        for (let i = 0; i < vec.length; i++) {
            vec[i] = Math.max(-clipValue, Math.min(clipValue, vec[i]));
        }
    }

    trainStep(sequence, targets) {
        this.forward(sequence);

        const grads = this.backward(sequence, targets);
        const cell = this.cell;

        this.optimizer.incrementT();
        this.optimizer.update(cell.W_z, grads.gradW_z, 'W_z');
        this.optimizer.update(cell.W_r, grads.gradW_r, 'W_r');
        this.optimizer.update(cell.W_h, grads.gradW_h, 'W_h');
        this.optimizer.update(cell.W_y, grads.gradW_y, 'W_y');
        this.optimizer.updateVector(cell.b_z, grads.gradB_z, 'b_z');
        this.optimizer.updateVector(cell.b_r, grads.gradB_r, 'b_r');
        this.optimizer.updateVector(cell.b_h, grads.gradB_h, 'b_h');
        this.optimizer.updateVector(cell.b_y, grads.gradB_y, 'b_y');

        return grads.totalLoss;
    }

    train(sequences, targetsList) {
        let totalLoss = 0;
        for (let i = 0; i < sequences.length; i++) {
            totalLoss += this.trainStep(sequences[i], targetsList[i]);
        }
        const avgLoss = totalLoss / sequences.length;
        this.lossHistory.push(avgLoss);
        this.epoch++;
        return avgLoss;
    }

    predict(sequence) {
        return this.forward(sequence, true);
    }

    getWeightStats() {
        return this.cell.getWeightStats();
    }

    reinitialize() {
        this.cell = new GRUCell(this.inputSize, this.hiddenSize, this.outputSize);
        this.optimizer = this.createOptimizer();
        this.resetHiddenState();
        this.epoch = 0;
        this.lossHistory = [];
    }

    setLearningRate(lr) {
        this.learningRate = lr;
        this.optimizer = this.createOptimizer();
    }

    setOptimizer(name) {
        this.optimizerName = name;
        this.optimizer = this.createOptimizer();
    }

    setHiddenSize(size) {
        this.hiddenSize = size;
        this.reinitialize();
    }
}

// GRU uses same datasets as RNN
const GRUDatasets = RNNDatasets;

// Export
window.GRUCell = GRUCell;
window.GRUNetwork = GRUNetwork;
window.GRUDatasets = GRUDatasets;
