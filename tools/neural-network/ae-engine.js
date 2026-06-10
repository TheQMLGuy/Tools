/**
 * Autoencoder Engine
 * Encoder-decoder MLP built on NeuralNetwork, trained to reconstruct its input
 * through a low-dimensional latent bottleneck.
 */

// ============================================
// AUTOENCODER NETWORK
// ============================================

class AutoencoderNetwork {
    constructor(inputDim = 64, hiddenSize = 16, latentDim = 2, config = {}) {
        this.inputDim = inputDim;
        this.hiddenSize = hiddenSize;
        this.latentDim = latentDim;

        this.activationName = config.activationName || 'sigmoid';
        this.optimizerName = config.optimizerName || 'adam';
        this.learningRate = config.learningRate || 0.01;

        this.buildNetwork();
    }

    buildNetwork() {
        // Hourglass: input -> hidden -> latent -> hidden -> input
        this.net = new NeuralNetwork(
            [this.inputDim, this.hiddenSize, this.latentDim, this.hiddenSize, this.inputDim],
            this.activationName,
            this.optimizerName,
            this.learningRate
        );
    }

    get epoch() { return this.net.epoch; }
    get lossHistory() { return this.net.lossHistory; }

    forward(input) {
        return this.net.forward(input);
    }

    // Latent code: output of the bottleneck layer
    // (layerOutputs[0] is the input, so index 2 is the output of weight layer 1)
    encode(input) {
        this.net.forward(input);
        return this.net.layerOutputs[2].slice();
    }

    reconstruct(input) {
        return this.net.forward(input).slice();
    }

    // Train to reproduce each input at the output
    train(inputs) {
        return this.net.train(inputs, inputs);
    }

    // Mean squared error per pixel for a single input
    reconstructionError(input) {
        const out = this.net.forward(input);
        let err = 0;
        for (let i = 0; i < input.length; i++) {
            err += Math.pow(out[i] - input[i], 2);
        }
        return err / input.length;
    }

    getWeightStats() {
        return this.net.getWeightStats();
    }

    reinitialize() {
        this.net.reset();
    }

    setLearningRate(lr) {
        this.learningRate = lr;
        this.net.setOptimizer(this.optimizerName, lr);
    }

    setHiddenSize(size) {
        this.hiddenSize = size;
        this.buildNetwork();
    }
}

// ============================================
// AUTOENCODER DATASETS
// Reuses the CNN 8x8 image generators, flattened to 64-vectors
// ============================================

const AEDatasets = {
    patterns: (numSamples = 60) => {
        const d = CNNDatasets.patterns(numSamples);
        return {
            vectors: d.images.map(img => img.flat()),
            labels: d.labels,
            classNames: d.classNames,
            images: d.images
        };
    },

    shapes: (numSamples = 60) => {
        const d = CNNDatasets.shapes(numSamples);
        return {
            vectors: d.images.map(img => img.flat()),
            labels: d.labels,
            classNames: d.classNames,
            images: d.images
        };
    }
};

// Export
window.AutoencoderNetwork = AutoencoderNetwork;
window.AEDatasets = AEDatasets;
