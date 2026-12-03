# Provjere

- `npm run build` prolazi. Provjerava TypeScript i Vite izgradnju.
- FFmpeg 7.1.5 iz naredbenog retka skratio je dvije testne snimke s razmacima i hrvatskim znakovima u nazivima. Jedna je imala zvuk, druga nije. FFprobe je potvrdio spojeni MP4 s H.264 slikom od 1920 × 1080 i AAC zvukom.
- Sljedeće su provjere pokretanje Tauri prozora, ponovno otvaranje spremljenog projekta, isti izvoz iz aplikacije, rad Windows instalacijskih paketa i mjerenja na 8 GB RAM-a.
- FFmpeg je primijenio isti slikovni filtar na PNG, JPG i BMP s razmacima, znakom % i hrvatskim znakom u nazivu. Svaki je probni MP4 sadržavao 1080p sliku i zvučnu traku te trajao 0,5 s.
- Zasebna FFmpeg provjera pomiješala je zvuk snimke i dužu glazbenu datoteku u izlazni MP4 s H.264 slikom i AAC zvukom. Slika je ostala na 1,00 s, a AAC zapis je trajao približno 1,02 s.
- FFmpeg provjera naslova s hrvatskim slovima, postotkom i dvotočkom potvrdila je crni prvi kadar i vidljiv naslov nakon 0,5 s.
- FFmpeg provjera prijelaza spojila je dva isječka od jedne sekunde. Analiza kadrova potvrdila je zatamnjenje, dva crna kadra na spoju, postupni povratak svjetline, ukupno 60 kadrova i trajanje od dvije sekunde.
- Provjera povijesti u Node.js potvrdila je grupiranje unosa, poništavanje, ponavljanje, odbacivanje grane nakon nove izmjene i granicu od 100 koraka. TypeScript i Vite izgradnja prolaze.
- Provjera lokalnih kopija u Node.js potvrdila je redoslijed po datumu, uklanjanje odabrane kopije, čitanje uz oštećen zapis i čuvanje putanja s hrvatskim znakovima. TypeScript i Vite izgradnja prolaze. Windows provjera treba zatvoriti aplikaciju s nespremljenim izmjenama, oporaviti projekt, nadograditi instalaciju 0.1.0 na 0.1.1 i provjeriti projekte i postavke.
- TypeScript i Vite izgradnja prolaze nakon uvođenja kanala za napredak i kontrole izvoza. Rust testovi pokrivaju otkazivanje prije pokretanja procesa i čitanje poruke neuspjelog procesa. Windows provjera nakon instalacije treba otkazati duži izvoz tijekom kodiranja i tijekom miješanja te ponoviti izvoz na istu lokaciju.
- Windows workflow instalira generirani NSIS paket na privremenom runneru, provjerava uključene datoteke i radi H.264/AAC probu iz instalirane kopije FFmpega. Ova provjera pokriva instalaciju i uključene alate. Cijeli radni scenarij u grafičkom sučelju provjerava se zasebno.
- Provjera ponovno povezanih datoteka u Node.js obuhvatila je putanje s hrvatskim znakovima, ponovljenu referencu na istu datoteku, odustajanje i kvar nepovezan s premještanjem. TypeScript i Vite izgradnja prolaze. Windows provjera treba otvoriti .videocat nakon premještanja medija, odabrati novu putanju, spremiti i ponovno otvoriti projekt.
