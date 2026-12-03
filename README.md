# VideoCat

Stvaraj bez ograničenja · Create without limits

VideoCat je desktop uređivač videa u razvoju. Trenutna verzija otvara lokalne snimke, organizira ih u jedan slijed, skraćuje ih, sprema projekt i priprema 1080p MP4 putem FFmpega. Aplikacija radi lokalno.

## Pokretanje na Windowsu

Za razvoj trebaju Node.js 24, Rust stable, Microsoft C++ Build Tools, WebView2 i preuzete medijske komponente. Skripta ih priprema i provjerava SHA-256.

```powershell
./scripts/prepare-windows-media.ps1
npm ci
npm run tauri dev
```

Odaberi **Novi projekt**, uvezi snimke i u inspektoru postavi početak i kraj odabranog isječka. Promijeni redoslijed po potrebi. **Spremi projekt** zapisuje datoteku .videocat s poveznicama na izvore. **Izvezi MP4** spaja isječke u datoteku od 1920 × 1080, 30 fps. Za pregled izvornog isječka potreban je kodek koji podržava WebView2.

## Izrada paketa

```powershell
./scripts/prepare-windows-media.ps1
npm run tauri build
```

Windows workflow izrađuje nepotpisane razvojne NSIS i MSI pakete kao artefakte izgradnje. FFmpeg i FFprobe nalaze se u paketu. Na Windowsu aplikacija najprije koristi alate iz instalacije. GitHub Actions provjerava izvodi li se H.264/AAC kodiranje i analiza instaliranim alatima uz ograničeni PATH.

Vidi [status funkcionalnosti](FEATURE_STATUS.md), [arhitekturu](ARCHITECTURE.md) i [provjere](TESTING.md).

**Uvezi medije** prihvaća i PNG, JPG ili BMP fotografije. Početno trajanje fotografije je 5 sekundi. U inspektoru ga možeš promijeniti. **Dodaj glazbu** dodaje jednu zvučnu datoteku od početka slijeda. Glasnoću podesi na glazbenoj traci ispod isječaka. Izvoz miješa glazbu sa zvukom snimaka i završava na kraju videa.

U inspektoru odabranog isječka upiši naslov i po želji uključi **Postupno pojavljivanje**. Naslov se sprema s projektom. Za izvoz naslova potrebni su FFmpeg s filtrom drawtext i Arial na Windowsu.

Za prijelaz kroz crno odaberi prvi od dva susjedna isječka i u inspektoru uključi **Prijelaz kroz crno do sljedećeg isječka**. Slika prvog isječka zatamnjuje se pred kraj, a slika sljedećeg postupno se vraća. Prijelaz ne mijenja trajanje slijeda i primjenjuje se na sliku.

**Poništi** i **Ponovi** prate do 100 izmjena u otvorenom projektu. Možeš ih koristiti iz gornje alatne trake ili s Ctrl+Z, Ctrl+Y i Ctrl+Shift+Z. Dok upisuješ u polje, prečaci za poništavanje pripadaju tom polju. Ctrl+S sprema projekt.

VideoCat sprema lokalne kopije nespremljenih izmjena. Nakon ponovnog pokretanja odaberi **Oporavi projekt** na početnom zaslonu. Oporavljeni projekt možeš spremiti zasebno. Kopija nestaje nakon uspješnog spremanja ili izričitog odbacivanja. Medijske datoteke ostaju na izvornim lokacijama.

Za ručno ažuriranje zatvori VideoCat i pokreni noviji instalacijski paket iste vrste. Za instalaciju putem EXE-a koristi novi setup EXE, a za MSI koristi novi MSI. Konfiguracija zadržava identitet aplikacije i blokira instaliranje starije verzije preko novije. Provjera nadogradnje i oporavka korisničkih podataka na instaliranom Windowsu još je otvorena. Automatsko ažuriranje iz aplikacije predviđeno je za kasniju fazu.

MP4 izvoz prikazuje broj dovršenih isječaka, spajanje i eventualno miješanje glazbe. **Otkaži izvoz** zaustavlja FFmpeg i uklanja privremene datoteke. Završno spremanje gotovog MP4-a obavlja se u jednom koraku.

Ako je izvorni medij premješten, pri otvaranju ili oporavku projekta VideoCat nudi odabir nove lokacije. Ponovno upotrijebljeni isječci iz iste datoteke koriste taj odabir. Spremi projekt da zadržiš nove putanje.

Odaberi **Omjer** 16:9, 9:16 ili 1:1 i **Kvalitetu** HD ili Full HD. Dimenzije izlaza prikazane su uz odabir. Pregled i MP4 smještaju cijelu snimku unutar kadra. Postavke se spremaju u projekt. Raniji projekti otvaraju se u 16:9 Full HD.

Za promjenu redoslijeda povuci isječak na lijevu ili desnu polovicu drugog isječka. Oznaka na njegovu rubu pokazuje mjesto umetanja. Gumbi za pomicanje lijevo i desno rade istu vrstu izmjene. **Dupliciraj isječak** ili Ctrl+D umeće kopiju iza odabranog isječka. Obje radnje možeš poništiti i ponoviti.

Vremenska traka uz naziv isječka prikazuje minijaturu njegove izvorne snimke ili fotografije. Izrada se odvija u pozadini, a isječci iz istog izvora koriste istu minijaturu tijekom sesije.
