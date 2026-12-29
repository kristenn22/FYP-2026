
const mysql = require('mysql2');
require('dotenv').config({
    path: require('path').join(__dirname, '.env')
});

const db = mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || 'incidentlab',
    port: Number(process.env.DB_PORT || 3306),
    ssl: process.env.DB_SSL === 'true'
        ? { rejectUnauthorized: true }
        : undefined
});

db.connect((err) => {
    if (err) {
        console.error('Database connection failed:', err);
        return;
    }

    console.log('Connected to IncidentLab database!');
});

module.exports = db;
