#!/usr/bin/env node
"use strict";

const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

function runCapture(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }
      reject(new Error(stderr.trim() || `${command} saiu com código ${code}`));
    });
  });
}

async function probeFile(input) {
  const { stdout } = await runCapture("ffprobe", [
    "-v",
    "error",
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    input,
  ]);
  return JSON.parse(stdout);
}

function isDecodableAudio(stream) {
  const name = (stream.codec_name || "").toLowerCase();
  const tag = (stream.codec_tag_string || "").toLowerCase();
  if (!name || name === "none" || name === "unknown") return false;
  if (name === "apac" || tag === "apac") return false;
  return true;
}

function pickStreams(probe) {
  const streams = probe.streams || [];
  const video = streams.find(
    (stream) =>
      stream.codec_type === "video" &&
      stream.codec_name &&
      stream.codec_name !== "none" &&
      stream.codec_name !== "unknown"
  );
  const audio =
    streams.find(
      (stream) => stream.codec_type === "audio" && stream.codec_name === "aac"
    ) || streams.find((stream) => stream.codec_type === "audio" && isDecodableAudio(stream));

  return {
    video,
    audio,
    duration: Number.parseFloat(probe.format && probe.format.duration) || 0,
    size: Number.parseInt(probe.format && probe.format.size, 10) || 0,
  };
}

function parseProgressLine(line, durationSec) {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (trimmed === "progress=end") return { percent: 100, done: true };
  const match = trimmed.match(/^out_time(?:_ms|_us)?=(\d+)/);
  if (!match || !durationSec) return null;
  let seconds = Number(match[1]);
  if (trimmed.startsWith("out_time_us=")) seconds /= 1_000_000;
  else if (trimmed.startsWith("out_time_ms=")) seconds /= 1000;
  const percent = Math.max(0, Math.min(99, (seconds / durationSec) * 100));
  return { percent, done: false };
}

function convertQtaToMp4({ input, output, onProgress }) {
  return new Promise(async (resolve, reject) => {
    try {
      if (!fs.existsSync(input)) {
        throw new Error(`Arquivo não encontrado: ${input}`);
      }

      const notify = (percent, message) => {
        if (typeof onProgress === "function") onProgress(percent, message);
      };

      notify(1, "Lendo faixas do QTA...");
      const info = pickStreams(await probeFile(input));
      if (!info.audio && !info.video) {
        throw new Error("Nenhuma faixa de áudio ou vídeo decodificável foi encontrada.");
      }

      const args = ["-y", "-hide_banner", "-i", input];
      if (info.video) {
        const videoCopy = ["h264", "hevc", "mpeg4", "av1"].includes(info.video.codec_name);
        args.push("-map", `0:${info.video.index}`);
        if (videoCopy) {
          args.push("-c:v", "copy");
          if (info.video.codec_name === "hevc") args.push("-tag:v", "hvc1");
        } else {
          args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "23");
        }
      } else {
        args.push("-vn");
      }

      if (info.audio) {
        const audioCopy = info.audio.codec_name === "aac";
        args.push("-map", `0:${info.audio.index}`);
        if (audioCopy) {
          args.push("-c:a", "copy");
        } else {
          args.push("-c:a", "aac", "-b:a", "192k");
        }
      }

      args.push("-movflags", "+faststart", "-progress", "pipe:1", "-nostats", output);

      notify(
        3,
        info.audio && info.audio.codec_name === "aac"
          ? "Copiando faixa AAC para MP4 (sem recodificar)..."
          : "Convertendo para MP4..."
      );

      const child = spawn("ffmpeg", args, { windowsHide: true });
      let stderr = "";
      let lastPercent = 3;

      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        for (const line of chunk.split(/\r?\n/)) {
          const parsed = parseProgressLine(line, info.duration);
          if (!parsed) continue;
          lastPercent = parsed.done ? 99 : Math.max(lastPercent, parsed.percent);
          notify(lastPercent, "Convertendo...");
        }
      });

      child.stderr.on("data", (chunk) => {
        stderr += chunk.toString();
      });

      child.on("error", (error) => {
        if (error.code === "ENOENT") {
          reject(new Error("ffmpeg não encontrado no PATH. Instale o ffmpeg e tente de novo."));
          return;
        }
        reject(error);
      });

      child.on("close", (code) => {
        if (code !== 0) {
          reject(new Error(stderr.trim().split("\n").slice(-8).join("\n") || `ffmpeg saiu com código ${code}`));
          return;
        }
        if (!fs.existsSync(output) || fs.statSync(output).size === 0) {
          reject(new Error("A conversão terminou sem gerar o MP4."));
          return;
        }
        notify(100, "Conversão concluída.");
        resolve({
          output,
          duration: info.duration,
          size: fs.statSync(output).size,
        });
      });
    } catch (error) {
      reject(error);
    }
  });
}

async function main() {
  const input = process.argv[2];
  const outputArg = process.argv[3];
  if (!input) {
    console.error("Uso: node convert.js arquivo.qta [saida.mp4]");
    process.exit(1);
  }
  const resolvedInput = path.resolve(input);
  const output = path.resolve(
    outputArg || path.join(path.dirname(resolvedInput), `${path.parse(resolvedInput).name}.mp4`)
  );

  try {
    const result = await convertQtaToMp4({
      input: resolvedInput,
      output,
      onProgress: (percent, message) => {
        process.stdout.write(`\r[${String(Math.round(percent)).padStart(3, " ")}%] ${message}`.padEnd(80, " "));
      },
    });
    process.stdout.write("\n");
    console.log(`MP4 gerado: ${result.output}`);
  } catch (error) {
    process.stdout.write("\n");
    console.error(error.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { convertQtaToMp4, probeFile, pickStreams };
