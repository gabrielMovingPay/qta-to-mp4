# Conversor QTA → MP3

Converte gravações `.qta` do gravador de voz do iPhone (iOS 18+) para `.mp3`.

O QTA traz duas faixas: AAC estéreo (compatível) e APAC espacial (o ffmpeg não decodifica). O script usa só o AAC e recodifica para MP3 192 kbps.

## Web

Requisitos: Node 18+ e [ffmpeg](https://ffmpeg.org/) no PATH.

```bash
npm install
npm start
```

Site público: [https://gabrielmovingpay.github.io/qta-to-mp4/](https://gabrielmovingpay.github.io/qta-to-mp4/)

A conversão no GitHub Pages roda no navegador. Arquivos grandes (1–2 GB) usam o servidor local:

```bash
npm install
npm start
```

Abra [http://localhost:3780](http://localhost:3780), solte o `.qta` e baixe o MP3.

## Linha de comando

PowerShell:

```powershell
.\convert.ps1 .\gravacao.qta
```

Node:

```bash
node convert.js gravacao.qta saida.mp3
```
