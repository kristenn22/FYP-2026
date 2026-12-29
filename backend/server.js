const path = require('path');
const express = require('express');
const cors = require('cors');
const { execFile } = require('child_process');
const db = require('./db');
const analyticsRoutes = require('./analyticsRoutes');

const app = express();

app.use(cors());
app.use(express.json());

const MONITORED_VM_ADDRESSES = new Set(['202.166.47.249', '70.153.146.236']);

// Prevent direct public access to backend files, dependencies, or env files
app.use((req, res, next) => {
    if (
        req.path.startsWith('/backend') ||
        req.path.startsWith('/node_modules') ||
        req.path.includes('.env')
    ) {
        return res.status(403).send('Forbidden');
    }
    next();
});

// Serve frontend files from project root
app.use(express.static(path.join(__dirname, '..')));

// Mount Isaac's analytics, safety scanner, and grading routes
app.use(analyticsRoutes);

// Test backend connection
app.get('/api/health', (req, res) => {
    res.send('IncidentLab Backend is running!');
});

app.get('/api/vm-status', (req, res) => {
    const address = typeof req.query.address === 'string' ? req.query.address : '';
    if (!MONITORED_VM_ADDRESSES.has(address)) {
        return res.status(400).json({ error: 'This VM address is not configured for monitoring.' });
    }

    const pingArgs = process.platform === 'win32'
        ? ['-n', '1', '-w', '2500', address]
        : ['-c', '1', '-W', '2', address];

    res.set('Cache-Control', 'no-store');
    execFile('ping', pingArgs, { timeout: 3500, windowsHide: true }, (error) => {
        if (error && typeof error.code !== 'number' && error.code !== 'ETIMEDOUT') {
            console.error(`Could not run ping for monitored VM ${address}:`, error);
            return res.status(500).json({ error: 'The VM health check could not be run.' });
        }

        res.json({
            address,
            status: error ? 'unavailable' : 'up',
            checkedAt: new Date().toISOString()
        });
    });
});

// Test database connection
app.get('/test-db', (req, res) => {
    db.query('SHOW TABLES', (err, results) => {
        if (err) {
            return res.status(500).json({ error: err.message });
        }
        res.json(results);
    });
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(`IncidentLab server running on port ${PORT}`);
});