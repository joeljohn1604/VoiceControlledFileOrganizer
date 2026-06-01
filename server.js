// server.js
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const stringSimilarity = require("string-similarity");
require("dotenv").config();

const app = express();
app.use(cors());
app.use(express.json());

// Serve uploaded files statically
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

// =====================
// MongoDB Connection
// =====================
mongoose.connect(process.env.MONGO_URI, {
  useNewUrlParser: true,
  useUnifiedTopology: true
}).then(() => console.log("✅ MongoDB Atlas connected"))
  .catch(err => console.error("❌ MongoDB error:", err));

// =====================
// Schemas
// =====================
const fileSchema = new mongoose.Schema({
  name: String,
  size: Number,
  type: String,
  folder: String,
  uploadedAt: { type: Date, default: Date.now },
  path: String,        // relative path in /uploads
  userId: mongoose.Schema.Types.ObjectId
});

const userSchema = new mongoose.Schema({
  username: { type: String, unique: true },
  email: String,
  password: String, // ⚠️ plain text for demo — hash in production!
  folders: [String],
  files: [fileSchema]
});

const User = mongoose.model("User", userSchema);

// =====================
// File Upload Setup
// =====================
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, "uploads/"),
  filename: (req, file, cb) =>
    cb(null, Date.now() + "-" + file.originalname)
});
const upload = multer({ storage });

// =====================
// Routes
// =====================

// Register new user
app.post("/register", async (req, res) => {
  try {
    const { username, email, password } = req.body;
    const exists = await User.findOne({ username });
    if (exists) return res.status(400).json({ message: "User already exists" });

    const newUser = new User({
      username,
      email,
      password,
      folders: ["Documents", "Images", "Videos", "Audio"],
      files: []
    });
    await newUser.save();
    res.json(newUser);
  } catch (err) {
    res.status(500).json({ message: "Error registering user", error: err });
  }
});

// Login
app.post("/login", async (req, res) => {
  const { username, password } = req.body;
  const user = await User.findOne({ username, password });
  if (!user) return res.status(401).json({ message: "Invalid credentials" });
  res.json(user);
});

// Get user data (refresh session)
app.get("/user/:id", async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: "User not found" });
    res.json(user);
  } catch (err) {
    res.status(500).json({ message: "Error fetching user", error: err });
  }
});
// Update user files (e.g., organize files)
app.put("/user/:id", async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    user.files = req.body.files; // overwrite with updated file list
    await user.save();

    res.json({ message: "Files updated", files: user.files });
  } catch (err) {
    res.status(500).json({ message: "Error updating files", error: err });
  }
});


// Upload file
app.post("/upload/:userId", upload.single("file"), async (req, res) => {
  try {
    const user = await User.findById(req.params.userId);
    if (!user) return res.status(404).json({ message: "User not found" });

    const fileMeta = {
      name: req.file.originalname,
      size: req.file.size,
      type: req.file.mimetype,
      folder: req.body.folder || "",
      uploadedAt: new Date(),
      path: req.file.filename,
      userId: user._id
    };

    console.log("📥 Saving file meta:", fileMeta);

    user.files.push(fileMeta);
    await user.save();

    // Return the saved subdocument (with _id) so the client can delete immediately
    const savedFile = user.files[user.files.length - 1];

    console.log("✅ File saved in DB for user:", user.username);
    res.json(savedFile);
  } catch (err) {
    console.error("❌ Upload error:", err);
    res.status(500).json({ message: "File upload failed", error: err });
  }
});


// List files
app.get("/files/:userId", async (req, res) => {
  try {
    const user = await User.findById(req.params.userId);
    if (!user) return res.status(404).json({ message: "User not found" });
    res.json(user.files);
  } catch (err) {
    res.status(500).json({ message: "Error fetching files", error: err });
  }
});

const fs = require("fs");

// ...other code...

app.delete("/file/:fileId", async (req, res) => {
  try {
    const { fileId } = req.params;
    console.log("🗑️ Delete request for fileId:", fileId);

    // Find the user who owns this file
    const user = await User.findOne({ "files._id": fileId });
    if (!user) {
      console.log("❌ No user found with fileId:", fileId);
      return res.status(404).json({ message: "File not found" });
    }

    // Find the file index in the user's files array
    const fileIndex = user.files.findIndex(f => f._id.toString() === fileId);
    if (fileIndex === -1) {
      console.log("❌ No file found in user's files");
      return res.status(404).json({ message: "File not found" });
    }

    const file = user.files[fileIndex];
    console.log("✅ File found, path:", file.path);

    // Delete the physical file if it exists
    const filePath = path.join(__dirname, "uploads", file.path);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      console.log("🗑️ Physical file deleted:", filePath);
    }

    // Remove the file from the user's files array
    user.files.splice(fileIndex, 1);
    await user.save();

    res.json({ message: "File deleted successfully" });
  } catch (err) {
    console.error("Delete error:", err);
    res.status(500).json({ message: "Error deleting file", error: err.message });
  }
});


// Create folder
app.post("/folder/:userId", async (req, res) => {
  try {
    const { folderName } = req.body;
    const user = await User.findById(req.params.userId);
    if (!user) return res.status(404).json({ message: "User not found" });

    if (user.folders.includes(folderName)) {
      return res.status(400).json({ message: "Folder already exists" });
    }

    user.folders.push(folderName);
    await user.save();
    res.json({ message: "Folder created", folders: user.folders });
  } catch (err) {
    res.status(500).json({ message: "Error creating folder", error: err });
  }
});
// Create folder
app.post("/folders/:userId", async (req, res) => {
  try {
    const { userId } = req.params;
    const { name } = req.body;

    const user = await User.findById(userId);
    if (!user.folders.includes(name)) {
      user.folders.push(name);
      await user.save();
    }
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: "Failed to create folder" });
  }
});

// Move file
app.put("/file/:id/move", async (req, res) => {
  try {
    const { id } = req.params;
    const { folder } = req.body;

    const user = await User.findOne({ "files._id": id });
    if (!user) return res.status(404).json({ error: "User not found" });

    // Fuzzy match for folder name
    const folderNames = user.folders.map(f => f.toLowerCase());
    const match = stringSimilarity.findBestMatch(folder.toLowerCase(), folderNames);
    const bestMatchIndex = match.bestMatchIndex;
    const bestMatchRating = match.bestMatch.rating;

    if (bestMatchRating > 0.4) {
      const actualFolder = user.folders[bestMatchIndex];

      const fileIndex = user.files.findIndex(f => f._id.toString() === id);
      if (fileIndex === -1) return res.status(404).json({ error: "File not found" });

      // Set folder using correct case
      user.files[fileIndex].folder = actualFolder;
      await user.save();

      res.json(user.files[fileIndex]);
    } else {
      return res.status(400).json({ error: "No close match for target folder" });
    }
  } catch (err) {
    res.status(500).json({ error: "Failed to move file" });
  }
});

// Organize files (alphabetical A→Z by name)
app.put("/files/:userId/organize", async (req, res) => {
  try {
    const { userId } = req.params;
    const user = await User.findById(userId);

    if (!user) return res.status(404).json({ error: "User not found" });

    user.files.sort((a, b) => {
      const nameA = (a.name || "").toLowerCase();
      const nameB = (b.name || "").toLowerCase();
      return nameA.localeCompare(nameB);
    });

    await user.save();
    res.json(user.files);
  } catch (err) {
    res.status(500).json({ error: "Failed to organize files" });
  }
});

// =====================
// Start Server
// =====================
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 Server running at http://localhost:${PORT}`));
