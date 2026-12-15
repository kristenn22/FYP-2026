
const express = require('express');
const cors = require('cors');
const db = require('./db');
const session = require("express-session");
const bcrypt = require("bcryptjs");
const createVmRouter = require("./vm-registration");
const { startMonitoring } = require("./vm-monitoring");

const app = express();
const dashboardOrigin = "http://127.0.0.1:4173";


app.use(cors({
    origin: dashboardOrigin,
    credentials: true
}));
app.use(express.json());
app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: "lax",
        secure: false
    }
}));


app.post("/api/login", (req, res) => {
    const email = req.body?.email;
    const password = req.body?.password;

    if (typeof email !== "string" ||
        typeof password !== "string" ||
        !email.trim() || !password) {
        return res.status(400).json({
            error: "Email and password are required"
        });
    }

    const sql = "SELECT CAST(id AS CHAR) AS id, email, password_hash FROM app_user WHERE email = ? AND is_active = 1 LIMIT 1";

    db.query(sql, [email.trim()], async (err, results) => {
        if (err) {
            console.error("Login database error:", err);
            return res.status(500).json({
                error: "Login is temporarily unavailable"
            });
        }

        try {
            if (results.length === 0) {
                return res.status(401).json({
                    error: "Invalid email or password"
                });
            }

            const user = results[0];
            const validPassword = await bcrypt.compare(
                password,
                user.password_hash
            );

            if (!validPassword) {
                return res.status(401).json({
                    error: "Invalid email or password"
                });
            }

            req.session.regenerate((sessionError) => {
                if (sessionError) {
                    return res.status(500).json({
                        error: "Unable to start login session"
                    });
                }

                req.session.userId = user.id;
                req.session.email = user.email;

                req.session.save((saveError) => {
                    if (saveError) {
                        return res.status(500).json({
                            error: "Unable to save login session"
                        });
                    }

                    res.json({
                        message: "Login successful",
                        email: user.email
                    });
                });
            });
        } catch (error) {
            console.error("Login verification error:", error);
            res.status(500).json({
                error: "Login is temporarily unavailable"
            });
        }
    });
});

app.post("/api/logout", (req, res) => {
    req.session.destroy((error) => {
        if (error) {
            return res.status(500).json({
                error: "Unable to log out"
            });
        }

        res.clearCookie("connect.sid", {
            path: "/"
        });

        res.json({
            message: "Logout successful"
        });
    });
});

app.get("/api/session", (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!req.session || !req.session.userId) {
        return res.status(401).json({
            authenticated: false
        });
    }

    res.json({
        authenticated: true,
        email: req.session.email
    });
});

app.use((req, res, next) => {
    if (!req.session || !req.session.userId) {
        return res.status(401).json({
            error: "Please log in first"
        });
    }

    next();
});

app.use("/api/vm-labs", createVmRouter(db.promise(), dashboardOrigin));
app.use("/api/vm-labs", (error, req, res, next) => {
    if (error.type === "entity.parse.failed") {
        return res.status(400).json({ error: "Invalid JSON." });
    }
    if (error.type === "entity.too.large") {
        return res.status(413).json({ error: "VM request is too large." });
    }
    next(error);
});

// Test backend connection
app.get('/', (req, res) => {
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

const PORT = 3000;

const server = app.listen(PORT, "127.0.0.1", () => {
    console.log(`IncidentLab server running on port ${PORT}`);
    if (process.env.ENABLE_VM_MONITORING === "true") {
        const stopMonitoring = startMonitoring(db.promise());
        server.once("close", stopMonitoring);
    }
});
