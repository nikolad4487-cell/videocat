# Vanjske komponente

Tauri i Tauri dialog koriste MIT ili Apache-2.0. React i Vite koriste MIT. TypeScript koristi Apache-2.0. Puni uvjeti razvojnih ovisnosti nalaze se u pripadajućim paketima.

Windows razvojni paket uključuje neizmijenjene zasebne izvršne datoteke FFmpeg i FFprobe 9.1 iz izdanja Gyan Essentials. Njihova licenca nalazi se uz izvršne datoteke. Gyanov opis izdanja navodi FFmpeg reviziju 74e4393595. GitHub Actions uz izgradnju izdaje zaseban artefakt s arhivom te revizije i konfiguracijom binarne izgradnje.

- [Binarno izdanje i revizija](https://github.com/GyanD/codexffmpeg/releases/tag/9.1)
- [FFmpeg izvor 74e4393595](https://github.com/FFmpeg/FFmpeg/tree/74e4393595)
- [Popis dodatnih biblioteka u Gyan izgradnji](https://www.gyan.dev/ffmpeg/builds/#libraries)

Prije javne stabilne distribucije treba potvrditi dostupnost točnog odgovarajućeg izvornog koda i licenci za sve biblioteke uglavljene u binarnu izgradnju.
