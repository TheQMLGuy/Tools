/**
 * QAGI Lab - Main Application
 * Entry point for the renderer process
 */

// Wait for DOM to be ready
document.addEventListener('DOMContentLoaded', async () => {
    console.log('QAGI Lab initializing...');

    // Check if libraries are loaded. The CDN fallbacks are the same files and
    // versions package-lock.json installs, pinned by hash (cdnjs publishes the
    // same sha512 values); index.html's CSP allows exactly these three URLs.
    if (typeof math === 'undefined') {
        console.warn('Math.js not loaded from node_modules, loading from CDN...');
        await loadScript('https://cdnjs.cloudflare.com/ajax/libs/mathjs/12.4.3/math.js',
            'sha512-4BmdBULAhVAm5LvIJjb3bfnlNgqc+s0++9FlFrT1ORhFes1TWI/18UkeZglQ9UUMtgrrqtIxcnXXrU2EDBzMSg==');
    }

    if (typeof Chart === 'undefined') {
        console.warn('Chart.js not loaded from node_modules, loading from CDN...');
        await loadScript('https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.5.1/chart.umd.js',
            'sha512-T/Zt9dXFrr8cLjWcDkt8WRUVNzj6c7K5y2G8xAAh1kGKcM+LdolRrNJR1bWwuulykpaNuRfFJKCKTzcsWTbKaw==');
    }

    if (typeof Plotly === 'undefined') {
        console.warn('Plotly not loaded from node_modules, loading from CDN...');
        await loadScript('https://cdnjs.cloudflare.com/ajax/libs/plotly.js/2.35.3/plotly.min.js',
            'sha512-7H/XbvOmUsf6mawBvmmx9BsPt9ew2NTwQ3QDSzNe6iyacDbCJU+7pBbZY1NdmTpuj7snxSsXasMYMiR2tv906g==');
    }

    // Configure Chart.js defaults
    if (typeof Chart !== 'undefined') {
        Chart.defaults.color = 'rgba(255, 255, 255, 0.7)';
        Chart.defaults.borderColor = 'rgba(255, 255, 255, 0.1)';
        Chart.defaults.font.family = 'Inter, sans-serif';
    }

    // Initialize tab manager
    tabManager = new TabManager();

    // Initialize integration panel (Data Hub UI)
    if (window.IntegrationPanel) {
        IntegrationPanel.init();
    }

    // Add keyboard shortcuts
    document.addEventListener('keydown', handleKeyboardShortcuts);

    // Log version info
    if (window.versions) {
        console.log(`Running on Electron ${window.versions.electron()}`);
        console.log(`Node ${window.versions.node()}`);
        console.log(`Chrome ${window.versions.chrome()}`);
    }

    console.log('QAGI Lab initialized successfully!');
});

/**
 * Load a script dynamically. With an integrity hash, the browser refuses the
 * file unless its bytes match (Subresource Integrity).
 */
function loadScript(src, integrity) {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        if (integrity) {
            script.integrity = integrity;
            script.crossOrigin = 'anonymous';
        }
        script.src = src;
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
    });
}

/**
 * Handle keyboard shortcuts
 */
function handleKeyboardShortcuts(e) {
    // Ctrl/Cmd + number to switch tabs
    if ((e.ctrlKey || e.metaKey) && e.key >= '1' && e.key <= '8') {
        e.preventDefault();
        const tabIndex = parseInt(e.key) - 1;
        const tabs = ['electrical', 'quantum', 'matrices', 'calculus', 'complex', 'statistics', 'bitwise', 'neuroscience'];
        if (tabs[tabIndex]) {
            tabManager.switchTab(tabs[tabIndex]);
        }
    }

    // Ctrl/Cmd + R to refresh current tab (for development)
    if ((e.ctrlKey || e.metaKey) && e.key === 'r' && !e.shiftKey) {
        // Let Electron handle the refresh
    }
}

/**
 * Global error handler
 */
window.onerror = function (msg, url, lineNo, columnNo, error) {
    console.error('Global error:', { msg, url, lineNo, columnNo, error });
    return false;
};

/**
 * Unhandled promise rejection handler
 */
window.onunhandledrejection = function (event) {
    console.error('Unhandled promise rejection:', event.reason);
};
