const path = require('path');
const express = require('express');
const cors = require('cors');
const db = require('./db');
const analyticsRoutes = require('./analyticsRoutes');

const app = express();

app.use(cors());
app.use(express.json());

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