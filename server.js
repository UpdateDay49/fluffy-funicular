// server.js
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require('pg');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// 1. Initialize the Postgres Pool
const pool = new Pool({
    connectionString: "postgresql://neondb_owner:npg_WBj5uwQkgCA7@ep-royal-sun-atg7x328.c-9.us-east-1.aws.neon.tech/neondb?sslmode=require",
    // Pool settings (optional but good for production)
    max: 20, // max number of clients in the pool
    idleTimeoutMillis: 30000,
});

// 2. Auto-Migration Engine
// This runs every time the server starts to ensure the database structure exists.
async function runMigrations() {
    console.log("🛠️  Checking Neon Database migrations...");
    
    const createUsersTable = `
        CREATE TABLE IF NOT EXISTS users (
            id SERIAL PRIMARY KEY,
            username VARCHAR(50) UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    `;
    
    const createMapsTable = `
        CREATE TABLE IF NOT EXISTS maps (
            id SERIAL PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            creator_id INT REFERENCES users(id) ON DELETE CASCADE,
            block_data JSONB NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    `;

    try {
        await pool.query(createUsersTable);
        await pool.query(createMapsTable);
        console.log("✅ Database migrations complete. Tables synchronized.");
    } catch (err) {
        console.error("❌ Migration failed! Check your connection string.", err.message);
    }
}

// Helper: Secure Password Hashing
function hashPassword(password) {
    return crypto.createHash('sha256').update(password).digest('hex');
}

// --- API ROUTES ---

// 3. API Status Check
app.get('/api/status', async (req, res) => {
    try {
        await pool.query('SELECT NOW()');
        res.json({ status: "Online", database: "Connected via Pool" });
    } catch (err) {
        res.status(500).json({ status: "Error", error: err.message });
    }
});

// 4. Auth: Register New Player
app.post('/api/auth/register', async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: "Missing fields" });

    try {
        const hashedPassword = hashPassword(password);
        const result = await pool.query(
            'INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username, created_at',
            [username, hashedPassword]
        );
        res.status(201).json({ message: "Registration successful!", user: result.rows[0] });
    } catch (err) {
        if (err.code === '23505') { 
            return res.status(400).json({ error: "Username already taken." });
        }
        res.status(500).json({ error: err.message });
    }
});

// 5. Auth: Player Login
app.post('/api/auth/login', async (req, res) => {
    const { username, password } = req.body;
    try {
        const result = await pool.query('SELECT * FROM users WHERE username = $1', [username]);
        if (result.rows.length === 0) return res.status(400).json({ error: "User not found" });

        const user = result.rows[0];
        const enteredHash = hashPassword(password);

        if (enteredHash !== user.password_hash) {
            return res.status(401).json({ error: "Incorrect password" });
        }

        res.json({ message: "Login successful!", user: { id: user.id, username: user.username } });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 6. Maps: Save Map Data
app.post('/api/maps/save', async (req, res) => {
    const { mapName, creatorId, blockData } = req.body;
    try {
        const result = await pool.query(
            'INSERT INTO maps (name, creator_id, block_data) VALUES ($1, $2, $3) RETURNING *',
            [mapName, creatorId, JSON.stringify(blockData)]
        );
        res.json({ message: "Map saved successfully!", map: result.rows[0] });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 7. Maps: Load User Maps
app.get('/api/maps/user/:userId', async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT * FROM maps WHERE creator_id = $1 ORDER BY created_at DESC', 
            [req.params.userId]
        );
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- SERVER BOOT SEQUENCE ---

// Start the server, THEN run migrations immediately
app.listen(PORT, async () => {
    console.log(`🚀 Elytopia Server booting up on http://localhost:${PORT}`);
    await runMigrations(); 
});
