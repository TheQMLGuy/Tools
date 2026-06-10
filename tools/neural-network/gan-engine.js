/**
 * GAN (Generative Adversarial Network) Engine
 * Generator and discriminator MLPs trained adversarially on 2D point
 * distributions with a least-squares (LSGAN) objective, which maps directly
 * onto NeuralNetwork's MSE-style backward pass.
 */

// ============================================
// GAN NETWORK
// ============================================

class GANNetwork {
    constructor(latentDim = 2, hiddenSize = 16, config = {}) {
        this.latentDim = latentDim;
        this.hiddenSize = hiddenSize;

        this.learningRate = config.learningRate || 0.01;
        // The discriminator learns slower than the generator; with equal
        // rates D wins outright, saturates, and G stops receiving gradients
        this.dLrRatio = config.dLrRatio || 0.2;
        this.dSteps = config.dSteps || 1;
        this.batchSize = config.batchSize || 32;

        this.buildNetworks();

        this.epoch = 0;
        this.gLossHistory = [];
        this.dLossHistory = [];
    }

    buildNetworks() {
        // Generator: latent noise -> 2D point (linear output is unbounded)
        this.generator = new NeuralNetwork(
            [this.latentDim, this.hiddenSize, this.hiddenSize, 2],
            'tanh', 'adam', this.learningRate
        );
        // Discriminator: 2D point -> realness score (1 = real, 0 = fake)
        this.discriminator = new NeuralNetwork(
            [2, this.hiddenSize, this.hiddenSize, 1],
            'tanh', 'adam', this.learningRate * this.dLrRatio
        );
    }

    // Bounded-but-leaky output squash: keeps generated points near [-1,1]^2
    // without ever zeroing the gradient (pure tanh kills the generator once
    // it saturates in a corner)
    squash(v) {
        return Math.tanh(v) + 0.05 * v;
    }

    squashDerivative(v) {
        const s = Math.tanh(v);
        return (1 - s * s) + 0.05;
    }

    // Standard normal sample (Box-Muller)
    gaussian() {
        const u = Math.max(1e-12, Math.random());
        const v = Math.random();
        return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    }

    sampleZ() {
        const z = new Array(this.latentDim);
        for (let i = 0; i < this.latentDim; i++) z[i] = this.gaussian();
        return z;
    }

    generatePoint(z) {
        const raw = this.generator.forward(z).slice();
        return [this.squash(raw[0]), this.squash(raw[1])];
    }

    generate(n) {
        const samples = [];
        for (let i = 0; i < n; i++) {
            samples.push(this.generatePoint(this.sampleZ()));
        }
        return samples;
    }

    score(point) {
        return this.discriminator.forward(point)[0];
    }

    // One discriminator update on a batch: real -> 1, fake -> 0
    trainDiscriminator(realBatch) {
        let loss = 0;
        for (const x of realBatch) {
            loss += this.discriminator.backward(x, 1);
        }
        for (let i = 0; i < realBatch.length; i++) {
            const xFake = this.generatePoint(this.sampleZ());
            loss += this.discriminator.backward(xFake, 0);
        }
        return loss / (2 * realBatch.length);
    }

    // One generator update: make D score fakes as real, with gradients
    // flowing through D (frozen) back into G
    trainGenerator(batchSize) {
        let loss = 0;
        for (let i = 0; i < batchSize; i++) {
            const z = this.sampleZ();
            const raw = this.generator.forward(z).slice();
            const xFake = [this.squash(raw[0]), this.squash(raw[1])];
            const score = this.discriminator.forward(xFake)[0];
            loss += Math.pow(score - 1, 2);

            // LSGAN generator gradient at D's output, pushed through D
            // without updating it, then through the output squash into G
            const dX = this.discriminator.backwardFromOutputGradient(xFake, [score - 1], false);
            const dRaw = [
                dX[0] * this.squashDerivative(raw[0]),
                dX[1] * this.squashDerivative(raw[1])
            ];
            this.generator.backwardFromOutputGradient(z, dRaw, true);
        }
        return loss / batchSize;
    }

    // One epoch: dSteps discriminator updates then one generator update
    train(realData) {
        const sampleBatch = () => {
            const batch = [];
            for (let i = 0; i < Math.min(this.batchSize, realData.length); i++) {
                batch.push(realData[Math.floor(Math.random() * realData.length)]);
            }
            return batch;
        };

        let dLoss = 0;
        for (let s = 0; s < this.dSteps; s++) {
            dLoss += this.trainDiscriminator(sampleBatch());
        }
        dLoss /= this.dSteps;

        const gLoss = this.trainGenerator(this.batchSize);

        this.dLossHistory.push(dLoss);
        this.gLossHistory.push(gLoss);
        this.epoch++;

        return { gLoss, dLoss };
    }

    // Fraction of reals scored > 0.5 plus fakes scored < 0.5
    discriminatorAccuracy(realData, numSamples = 50) {
        let correct = 0;
        const n = Math.min(numSamples, realData.length);
        for (let i = 0; i < n; i++) {
            const real = realData[Math.floor(Math.random() * realData.length)];
            if (this.score(real) > 0.5) correct++;
            const fake = this.generatePoint(this.sampleZ());
            if (this.score(fake) < 0.5) correct++;
        }
        return (correct / (2 * n)) * 100;
    }

    getWeightStats() {
        const g = this.generator.getWeightStats();
        const d = this.discriminator.getWeightStats();
        return { count: g.count + d.count };
    }

    reinitialize() {
        this.generator.reset();
        this.discriminator.reset();
        this.epoch = 0;
        this.gLossHistory = [];
        this.dLossHistory = [];
    }

    setLearningRate(lr) {
        this.learningRate = lr;
        this.generator.setOptimizer('adam', lr);
        this.discriminator.setOptimizer('adam', lr * this.dLrRatio);
    }

    setDSteps(n) {
        this.dSteps = n;
    }

    setLatentDim(dim) {
        this.latentDim = dim;
        this.buildNetworks();
    }

    setHiddenSize(size) {
        this.hiddenSize = size;
        this.buildNetworks();
    }
}

// ============================================
// GAN DATASETS - 2D point distributions in roughly [-1, 1]^2
// ============================================

const GANDatasets = {
    ring: (numSamples = 200) => {
        const points = [];
        for (let i = 0; i < numSamples; i++) {
            const angle = Math.random() * Math.PI * 2;
            const radius = 0.7 + (Math.random() - 0.5) * 0.15;
            points.push([radius * Math.cos(angle), radius * Math.sin(angle)]);
        }
        return points;
    },

    twoMoons: (numSamples = 200) => {
        const points = [];
        for (let i = 0; i < numSamples; i++) {
            const angle = Math.random() * Math.PI;
            const noise = () => (Math.random() - 0.5) * 0.12;
            if (i % 2 === 0) {
                points.push([Math.cos(angle) * 0.6 - 0.3 + noise(), Math.sin(angle) * 0.6 - 0.15 + noise()]);
            } else {
                points.push([Math.cos(angle) * 0.6 + 0.3 + noise(), -Math.sin(angle) * 0.6 + 0.15 + noise()]);
            }
        }
        return points;
    },

    gaussianMixture: (numSamples = 200) => {
        const centers = [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]];
        const points = [];
        for (let i = 0; i < numSamples; i++) {
            const c = centers[i % centers.length];
            const g = () => {
                const u = Math.max(1e-12, Math.random());
                const v = Math.random();
                return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
            };
            points.push([c[0] + g() * 0.1, c[1] + g() * 0.1]);
        }
        return points;
    },

    spiral: (numSamples = 200) => {
        const points = [];
        for (let i = 0; i < numSamples; i++) {
            const t = (i / numSamples) * 3 * Math.PI;
            const radius = 0.08 + (t / (3 * Math.PI)) * 0.75;
            const noise = () => (Math.random() - 0.5) * 0.06;
            points.push([radius * Math.cos(t) + noise(), radius * Math.sin(t) + noise()]);
        }
        return points;
    }
};

// Export
window.GANNetwork = GANNetwork;
window.GANDatasets = GANDatasets;
