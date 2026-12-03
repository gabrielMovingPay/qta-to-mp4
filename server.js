"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const express = require("express");
const multer = require("multer");
const { convertQtaToMp3 } = require("./convert");

const PORT = Number(process.env.PORT) || 3780;
const ROOT = __dirname;
const UPLOADS = path.join(ROOT, "uploads");
const OUTPUTS = path.join(ROOT, "outputs");
const MAX_BYTES = 3 * 1024 * 1024 * 1024;

fs.mkdirSync(UPLOADS, { recursive: true });
fs.mkdirSync(OUTPUTS, { recursive: true });

const jobs = new Map();

function newId() {
  return crypto.randomBytes(8).toString("hex");
}

function safeDownloadName(originalName) {
  const base = path.parse(originalName || "audio").name.replace(/[^\w\- .()[\]]+/g, "_").trim() || "audio";
  return `${base}.mp3`;
}

function sendEvent(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

const storage = multer.diskStorage({
  destination: UPLOADS,
  filename(req, file, cb) {
    const id = newId();
    req.jobId = id;
    const ext = path.extname(file.originalname || ".qta") || ".qta";
    cb(null, id + ext.toLowerCase());
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_BYTES },
});

const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => {
  req.setTimeout(0);
  res.setTimeout(0);
  next();
});
app.use(express.static(path.join(ROOT, "public")));

app.get("/api/health", (req, res) => {
  res.json({ ok: true, engine: "ffmpeg", output: "mp3" });
});

app.post("/api/upload", (req, res) => {
  upload.single("file")(req, res, (error) => {
    if (error) {
      const tooBig = error.code === "LIMIT_FILE_SIZE";
      res.status(tooBig ? 413 : 400).json({
        error: tooBig ? "Arquivo acima de 3 GB." : error.message,
      });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: "Nenhum arquivo enviado." });
      return;
    }

    const id = req.jobId;
    jobs.set(id, {
      id,
      originalName: req.file.originalname,
      downloadName: safeDownloadName(req.file.originalname),
      input: req.file.path,
      output: path.join(OUTPUTS, `${id}.mp3`),
      status: "uploaded",
      progress: 0,
      message: "Arquivo recebido.",
      error: null,
    });

    res.json({
      id,
      name: req.file.originalname,
      size: req.file.size,
    });
  });
});

app.get("/api/convert/:id", async (req, res) => {
  const job = jobs.get(req.params.id);
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  if (!job) {
    sendEvent(res, "fail", { error: "Job nao encontrado. Envie o arquivo de novo." });
    res.end();
    return;
  }

  if (job.status === "done") {
    sendEvent(res, "done", {
      downloadUrl: `/api/download/${job.id}`,
      name: job.downloadName,
    });
    res.end();
    return;
  }

  if (job.status === "error") {
    sendEvent(res, "fail", { error: job.error || "Falha na conversao." });
    res.end();
    return;
  }

  if (job.status === "converting") {
    sendEvent(res, "progress", { percent: job.progress, message: job.message });
    const timer = setInterval(() => {
      sendEvent(res, "progress", { percent: job.progress, message: job.message });
      if (job.status === "done") {
        clearInterval(timer);
        sendEvent(res, "done", {
          downloadUrl: `/api/download/${job.id}`,
          name: job.downloadName,
        });
        res.end();
      } else if (job.status === "error") {
        clearInterval(timer);
        sendEvent(res, "fail", { error: job.error });
        res.end();
      }
    }, 400);
    req.on("close", () => clearInterval(timer));
    return;
  }

  job.status = "converting";
  sendEvent(res, "progress", { percent: 1, message: "Iniciando conversao..." });

  try {
    await convertQtaToMp3({
      input: job.input,
      output: job.output,
      onProgress(percent, message) {
        job.progress = percent;
        job.message = message;
        sendEvent(res, "progress", { percent, message });
      },
    });
    job.status = "done";
    job.progress = 100;
    sendEvent(res, "done", {
      downloadUrl: `/api/download/${job.id}`,
      name: job.downloadName,
    });
  } catch (error) {
    job.status = "error";
    job.error = error.message;
    sendEvent(res, "fail", { error: error.message });
  } finally {
    res.end();
  }
});

app.get("/api/download/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job || job.status !== "done" || !fs.existsSync(job.output)) {
    res.status(404).json({ error: "MP3 ainda nao esta pronto." });
    return;
  }
  res.download(job.output, job.downloadName, (error) => {
    if (error) {
      console.error(error);
    }
  });
});

app.use((error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  res.status(500).json({ error: error.message || "Erro interno." });
});

const server = app.listen(PORT, () => {
  console.log(`Conversor QTA -> MP3 em http://localhost:${PORT}`);
});
server.timeout = 0;
server.headersTimeout = 0;
server.requestTimeout = 0;
server.keepAliveTimeout = 0;
