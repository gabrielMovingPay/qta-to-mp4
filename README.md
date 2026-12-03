# Conversor QTA → MP4

Converte gravações `.qta` do gravador de voz do iPhone (iOS 18+) para `.mp4`.

O QTA traz duas faixas: AAC estéreo (compatível) e APAC espacial (o ffmpeg não decodifica). O script copia só o AAC, sem recodificar — o caminho certo para arquivos grandes (~1 GB).

## Web

Requisitos: Node 18+ e [ffmpeg](https://ffmpeg.org/) no PATH.

```bash
npm install
npm start
```

Abra [http://localhost:3780](http://localhost:3780), solte o `.qta` e baixe o MP4.

## Linha de comando

PowerShell:

```powershell
.\convert.ps1 .\gravacao.qta
```

Node:

```bash
node convert.js gravacao.qta saida.mp4
```
