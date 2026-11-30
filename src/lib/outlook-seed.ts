import type { OutlookMacroSignals, OutlookWorkforceImplications } from "@/db/schema";

export interface OutlookSourceSeed {
  sourceCode: string;
  outlookIndustry:
    | "Coal Mining"
    | "Nickel"
    | "Banking"
    | "Insurance"
    | "Petrochemical"
    | "Renewable Energy"
    | "Trading"
    | "Education";
  publisher: string;
  publisherCategory: "MULTILATERAL" | "ENERGY_AGENCY" | "REGULATOR" | "INDUSTRY_RESEARCH";
  reportTitle: string;
  publicationDate: string; // YYYY-MM-DD
  sourceUrl: string;
  outlookHorizon: string;
  macroSignals: OutlookMacroSignals;
  workforceImplications: OutlookWorkforceImplications;
  uncertaintyNotes: string;
}

export const APPROVED_OUTLOOK_INDUSTRIES = [
  "Coal Mining",
  "Nickel",
  "Banking",
  "Insurance",
  "Petrochemical",
  "Renewable Energy",
  "Trading",
  "Education",
] as const;

export type ApprovedOutlookIndustry = (typeof APPROVED_OUTLOOK_INDUSTRIES)[number];

export const APPROVED_PUBLISHER_DOMAINS = [
  "imf.org",
  "worldbank.org",
  "hdl.handle.net",
  "documents.worldbank.org",
  "oecd.org",
  "iea.org",
  "ojk.go.id",
  "bi.go.id",
  "esdm.go.id",
  "bps.go.id",
  "irena.org",
  "bis.org",
  "wto.org",
] as const;

/**
 * Curated, genuinely verified official publications across all 8 mapped Slide 5 industries.
 * Every publisher, title, publication date, and URL corresponds to an actual official report.
 * Horizon limitations and uncertainty notes are recorded explicitly per UAT OUTLOOK criteria.
 */
export const VERIFIED_OUTLOOK_SEEDS: OutlookSourceSeed[] = [
  {
    sourceCode: "IEA_COAL_2025",
    outlookIndustry: "Coal Mining",
    publisher: "International Energy Agency (IEA)",
    publisherCategory: "ENERGY_AGENCY",
    reportTitle: "Coal 2025 — Analysis and forecast to 2030",
    publicationDate: "2025-12-17",
    sourceUrl: "https://www.iea.org/reports/coal-2025",
    outlookHorizon: "2025–2030 (covers 2027–2029)",
    macroSignals: {
      demand:
        "Konsumsi batu bara global mencapai plateau historis (~8,85 miliar ton pada 2025) dan diproyeksikan mulai melandai bertahap (~3% lebih rendah pada 2030) seiring ekspansi EBT dan pasokan LNG.",
      pricingOrCommodity:
        "Normalisasi harga batu bara pasca-lonjakan 2022 menekan margin dibanding puncak siklus; profitabilitas makin bergantung pada efisiensi biaya tambang (strip ratio & hauling).",
      regulation:
        "Tekanan transisi energi global, komitmen dekarbonisasi negara importir utama, serta regulasi reklamasi, keselamatan tambang, dan DMO domestik.",
      technology:
        "Adopsi fleet management digital, predictive maintenance alat berat, automasi dispatch, serta pemantauan emisi dan keselamatan berbasis sensor.",
      keyRisks: [
        "Volatilitas harga ekspor dan percepatan substitusi EBT/gas di pasar Asia",
        "Kenaikan biaya operasional di tambang dengan strip ratio menua",
        "Risiko kepatuhan ESG, perizinan, dan akses pembiayaan hijau",
      ],
    },
    workforceImplications: {
      capacity:
        "Fokus kapasitas bergeser dari ekspansi agresif menuju disiplin biaya per ton dan keandalan operasional di lokasi tambang inti.",
      fixedVsVariable:
        "Struktur tenaga kerja perlu menjaga fleksibilitas porsi kontraktor/variabel agar adaptif terhadap siklus harga komoditas tanpa membebani fixed cost permanen.",
      productivityLens:
        "Revenue/HC sangat sensitif terhadap harga komoditas (bukan semata efisiensi karyawan), sehingga perlu dipantau berdampingan dengan stabilitas HC dan keandalan operasi.",
      capabilityRisks: [
        "Kesenjangan kapabilitas digital mining, data analytics, dan predictive maintenance",
        "Ketergantungan pada teknisi & engineer tambang berpengalaman (aging workforce & retensi di site terpencil)",
        "Kebutuhan kompetensi baru di bidang ESG compliance, mine reclamation, dan transisi energi",
      ],
    },
    uncertaintyNotes:
      "Proyeksi IEA (Des 2025) sangat sensitif terhadap cuaca ekstrem, pertumbuhan listrik Tiongkok/India, harga LNG, dan jadwal pensiun PLTU. Tren makro tidak dapat langsung menentukan angka penambahan atau pengurangan HC.",
  },
  {
    sourceCode: "WB_CMO_OCT_2026_COAL",
    outlookIndustry: "Coal Mining",
    publisher: "World Bank",
    publisherCategory: "MULTILATERAL",
    reportTitle: "Commodity Markets Outlook, October 2026",
    publicationDate: "2026-10-29",
    sourceUrl: "https://hdl.handle.net/10986/45735",
    outlookHorizon: "2026–2028 (partial 2027–2029; 2029 requires scenario extension)",
    macroSignals: {
      demand:
        "Permintaan energi fosil global menunjukkan moderasi bertahap di tengah perlambatan pertumbuhan industri dan diversifikasi bauran energi.",
      pricingOrCommodity:
        "Indeks harga komoditas energi menghadapi tekanan siklikal dan risiko geopolitik yang memicu fluktuasi tajam antar-tahun.",
      regulation:
        "Kebijakan perdagangan lintas batas dan pajak/standar karbon meningkatkan kompleksitas akses pasar ekspor.",
      technology:
        "Efisiensi logistik dan optimasi rantai pasok menjadi pembeda margin utama saat harga acuan termoderasi.",
      keyRisks: [
        "Kejutan geopolitik yang memicu volatilitas tarif logistik dan harga energi",
        "Perlambatan ekonomi mitra dagang utama di Asia Timur",
      ],
    },
    workforceImplications: {
      capacity:
        "Perencanaan kapasitas sebaiknya menggunakan skenario multi-harga (base/downside) alih-alih satu proyeksi linear.",
      fixedVsVariable:
        "Pengendalian rasio biaya tenaga kerja tetap melalui workforce flexibility dan multi-skilling operator/teknisi.",
      productivityLens:
        "Evaluasi produktivitas perlu memisahkan dampak fluktuasi harga komoditas dari produktivitas operasional tim.",
      capabilityRisks: [
        "Kesiapan talenta komersial & manajemen risiko harga/logistik",
        "Ketangguhan manajemen keselamatan (HSE) di bawah tekanan efisiensi biaya",
      ],
    },
    uncertaintyNotes:
      "Cakupan proyeksi resmi World Bank CMO edisi Okt 2026 umumnya hingga 2028; untuk horizon 2029 diperlukan diskusi skenario bersama SWP Sr Expert.",
  },
  {
    sourceCode: "IEA_CRITICAL_MINERALS_2025",
    outlookIndustry: "Nickel",
    publisher: "International Energy Agency (IEA)",
    publisherCategory: "ENERGY_AGENCY",
    reportTitle: "Global Critical Minerals Outlook 2025",
    publicationDate: "2025-05-21",
    sourceUrl: "https://www.iea.org/reports/global-critical-minerals-outlook-2025",
    outlookHorizon: "2025–2030/2035 (covers 2027–2029)",
    macroSignals: {
      demand:
        "Permintaan mineral transisi energi terus meningkat secara struktural hingga 2030–2040, dengan permintaan nikel jangka panjang diproyeksikan berlipat ganda seiring elektrifikasi dan baterai.",
      pricingOrCommodity:
        "Ekspansi pasokan jangka pendek (termasuk dari Indonesia) memberi tekanan turun pada harga logam baterai, menciptakan kondisi oversupply siklikal meski tren jangka panjang positif.",
      regulation:
        "Kebijakan hilirisasi domestik, standar keterlacakan rantai pasok (traceability), serta tuntutan dekarbonisasi smelter (intensitas karbon rendah) makin ketat.",
      technology:
        "Pergeseran kimia baterai (LFP vs NMC), efisiensi HPAL/RKEF, pengelolaan tailing, dan otomasi proses metalurgi.",
      keyRisks: [
        "Tekanan harga akibat kelebihan pasokan jangka pendek dan pergeseran pangsa baterai non-nikel (LFP)",
        "Risiko lingkungan, keselamatan smelter, dan standar ESG internasional",
        "Konsentrasi rantai pasok pemurnian dan hambatan perdagangan/insentif baterai global",
      ],
    },
    workforceImplications: {
      capacity:
        "Pertumbuhan kapasitas hilirisasi membutuhkan kesiapan talenta teknik spesialis tanpa mengorbankan standar keselamatan proses.",
      fixedVsVariable:
        "Perlu membedakan tenaga kerja proyek/ekspansi (kontrak/berbasis fase konstruksi) dari tim operasi & metalurgi inti (fixed core).",
      productivityLens:
        "Kenaikan Revenue/HC pada fase ramp-up tidak boleh menutupi risiko kekurangan engineer proses dan HSE di lapangan.",
      capabilityRisks: [
        "Kelangkaan metallurgist, chemical/process engineer (HPAL/smelter), dan spesialis automasi industri",
        "Kompetensi keselamatan proses (process safety), pengelolaan limbah/tailing, dan pelaporan ESG/traceability",
        "Risiko attrition talenta spesialis nikel akibat persaingan ketat antar-pemain hilirisasi",
      ],
    },
    uncertaintyNotes:
      "Publikasi IEA Mei 2025 menekankan ketidakpastian tinggi pada kecepatan adopsi EV, pangsa pasar baterai LFP vs berbasis nikel, serta kebijakan tarif dagang negara tujuan ekspor.",
  },
  {
    sourceCode: "IMF_GFSR_OCT_2026_BANKING",
    outlookIndustry: "Banking",
    publisher: "International Monetary Fund (IMF)",
    publisherCategory: "MULTILATERAL",
    reportTitle: "Global Financial Stability Report, October 2026: Resilience, Risk, and Transformation",
    publicationDate: "2026-10-13",
    sourceUrl:
      "https://www.imf.org/en/publications/gfsr/issues/2026/10/13/global-financial-stability-report-october-2026",
    outlookHorizon: "2026–2029",
    macroSignals: {
      demand:
        "Pertumbuhan kredit dan layanan keuangan tetap resilien namun selektif di tengah dinamika suku bunga global dan kehati-hatian kualitas aset.",
      pricingOrCommodity:
        "Tekanan pada net interest margin (NIM) dan biaya dana menuntut diversifikasi fee-based income dan efisiensi operasional (cost-to-income ratio).",
      regulation:
        "Penguatan tata kelola risiko siber, ketahanan operasional digital, perlindungan data nasabah, serta pengawasan risiko kredit dan iklim.",
      technology:
        "Percepatan perbankan digital, analitik kredit berbasis AI, otomasi back-office, dan modernisasi core banking.",
      keyRisks: [
        "Risiko kualitas aset/NPL pada segmen yang sensitif terhadap suku bunga dan perlambatan ekonomi",
        "Ancaman keamanan siber, fraud digital, dan gangguan layanan pihak ketiga",
        "Persaingan dari bank digital dan fintech pada segmen ritel dan UMKM",
      ],
    },
    workforceImplications: {
      capacity:
        "Realokasi kapasitas dari peran transaksional cabang/operasional manual menuju advisory, manajemen risiko, dan engineering digital.",
      fixedVsVariable:
        "Porsi HC bank cenderung padat karya pada fungsi layanan & operasional; transformasi membutuhkan reskilling terencana daripada perubahan HC mendadak.",
      productivityLens:
        "Revenue/HC perbankan secara struktural jauh lebih rendah daripada sektor tambang (Rule 3), sehingga pemantauan yang valid adalah tren internal perbankan (mis. pertumbuhan konsisten 2020–2026) dan efisiensi proses.",
      capabilityRisks: [
        "Kesenjangan kapabilitas cybersecurity, cloud/core engineering, data science, dan AI governance",
        "Kebutuhan upskilling relationship manager & credit analyst untuk pembiayaan sektor transisi dan risiko baru",
        "Risiko ketimpangan beban kerja selama migrasi operasional manual ke digital",
      ],
    },
    uncertaintyNotes:
      "Penilaian IMF GFSR Okt 2026 mencerminkan kondisi stabilitas keuangan global; implikasi ke bank domestik tetap dipengaruhi kebijakan suku bunga Bank Indonesia dan regulasi OJK.",
  },
  {
    sourceCode: "IMF_GFSR_OCT_2026_INSURANCE",
    outlookIndustry: "Insurance",
    publisher: "International Monetary Fund (IMF)",
    publisherCategory: "MULTILATERAL",
    reportTitle: "Global Financial Stability Report, October 2026: Resilience, Risk, and Transformation",
    publicationDate: "2026-10-13",
    sourceUrl:
      "https://www.imf.org/en/publications/gfsr/issues/2026/10/13/global-financial-stability-report-october-2026",
    outlookHorizon: "2026–2029",
    macroSignals: {
      demand:
        "Kebutuhan proteksi risiko (kesehatan, properti, korporasi, dan iklim) terus meningkat, membuka ruang penetrasi asuransi yang lebih dalam.",
      pricingOrCommodity:
        "Volatilitas pasar obligasi/investasi dan inflasi klaim (termasuk klaim medis dan risiko bencana) memengaruhi profitabilitas underwriting dan hasil investasi.",
      regulation:
        "Standar pelaporan keuangan asuransi (PSAK 117 / IFRS 17), kecukupan permodalan berbasis risiko (RBC), dan tata kelola produk/distribusi.",
      technology:
        "Digitalisasi klaim, underwriting berbasis data/aktuaria modern, deteksi fraud otomatis, dan distribusi omnichannel/bancassurance.",
      keyRisks: [
        "Inflasi klaim medis dan frekuensi kerugian akibat cuaca ekstrem",
        "Volatilitas imbal hasil portofolio investasi dan mismatch aset-liabilitas (ALM)",
        "Kompleksitas kepatuhan standar akuntansi & regulasi permodalan",
      ],
    },
    workforceImplications: {
      capacity:
        "Kebutuhan penguatan kapasitas spesialis teknis (aktuaria, underwriting, klaim kompleks) di tengah otomasi administrasi polis.",
      fixedVsVariable:
        "Kombinasi tim inti spesialis/governance (fixed) dengan kanal distribusi/mitra yang fleksibel sesuai pertumbuhan premi.",
      productivityLens:
        "Revenue/HC asuransi dipengaruhi komposisi premi dan struktur kanal distribusi; harus dievaluasi bersama rasio klaim dan kualitas underwriting.",
      capabilityRisks: [
        "Kelangkaan aktuaris tersertifikasi, spesialis IFRS 17/PSAK 117, dan risk/ALM modeling",
        "Kesenjangan talenta data analytics untuk pricing underwriting & deteksi fraud klaim",
        "Kebutuhan kapabilitas digital product & customer experience",
      ],
    },
    uncertaintyNotes:
      "Laporan IMF GFSR Okt 2026 menyoroti risiko makro-finansial non-bank/asuransi secara global; proyeksi spesifik pasar domestik bergantung pada regulasi OJK dan tren klaim lokal.",
  },
  {
    sourceCode: "IMF_WEO_OCT_2026_PETROCHEM",
    outlookIndustry: "Petrochemical",
    publisher: "International Monetary Fund (IMF)",
    publisherCategory: "MULTILATERAL",
    reportTitle: "World Economic Outlook, October 2026: Resilience Under Strain, Urgent Choices",
    publicationDate: "2026-10-12",
    sourceUrl:
      "https://www.imf.org/en/Publications/WEO/Issues/2026/10/12/world-economic-outlook-october-2026",
    outlookHorizon: "2026–2029",
    macroSignals: {
      demand:
        "Permintaan produk petrokimia mengikuti pertumbuhan manufaktur, konstruksi, dan konsumsi domestik/regional yang diproyeksikan tumbuh moderat di tengah fragmentasi perdagangan.",
      pricingOrCommodity:
        "Margin petrokimia sangat dipengaruhi spread harga bahan baku (naphtha/gas) terhadap harga produk akhir serta dinamika kapasitas produksi regional di Asia.",
      regulation:
        "Tuntutan efisiensi energi pabrik, pengurangan emisi proses industri, standar keselamatan bahan kimia berbahaya, dan regulasi ekonomi sirkular/plastik.",
      technology:
        "Optimasi proses pabrik (advanced process control), predictive maintenance peralatan kritis, dan eksplorasi bahan baku/proses lebih rendah karbon.",
      keyRisks: [
        "Tekanan margin akibat kelebihan kapasitas petrokimia regional dan fluktuasi harga feedstock energi",
        "Risiko downtime tak terencana pada fasilitas pabrik berintensitas modal tinggi",
        "Kenaikan biaya kepatuhan lingkungan dan efisiensi energi",
      ],
    },
    workforceImplications: {
      capacity:
        "Kebutuhan menjaga kesiapan operator & engineer keandalan pabrik (plant reliability) agar utilisasi tetap tinggi di tengah margin ketat.",
      fixedVsVariable:
        "Tim inti operasi/keselamatan pabrik bersifat fixed dan kritis; pekerjaan turnaround/maintenance berkala dapat memanfaatkan skema variabel/kontraktor tersertifikasi.",
      productivityLens:
        "Revenue/HC petrokimia dipengaruhi siklus harga feedstock & produk; evaluasi internal perlu dipadukan dengan reliabilitas operasi dan keselamatan kerja.",
      capabilityRisks: [
        "Regenerasi engineer proses, reliability/maintenance engineer, dan spesialis process safety (PSM)",
        "Kompetensi digital plant (APC, sensor IoT, analitik energi) untuk menekan biaya produksi",
        "Kesiapan kapabilitas dekarbonisasi industri dan pengelolaan lingkungan",
      ],
    },
    uncertaintyNotes:
      "IMF WEO Okt 2026 menyediakan kerangka makroekonomi global hingga 2029; dinamika margin sub-sektor petrokimia spesifik memerlukan verifikasi tambahan dari laporan feedstock & kapasitas regional.",
  },
  {
    sourceCode: "IEA_RENEWABLES_2025",
    outlookIndustry: "Renewable Energy",
    publisher: "International Energy Agency (IEA)",
    publisherCategory: "ENERGY_AGENCY",
    reportTitle: "Renewables 2025 — Analysis and forecast to 2030",
    publicationDate: "2025-10-07",
    sourceUrl: "https://www.iea.org/reports/renewables-2025",
    outlookHorizon: "2025–2030 (covers 2027–2029)",
    macroSignals: {
      demand:
        "Kapasitas listrik terbarukan global diproyeksikan berlipat ganda antara 2025 dan 2030 (+4.600 GW), dengan Solar PV menyumbang hampir 80% pertumbuhan global.",
      pricingOrCommodity:
        "Biaya teknologi solar PV dan baterai penyimpanan makin kompetitif, tetapi kelayakan proyek tetap sensitif terhadap biaya pembiayaan (financing cost) dan tarif PPA.",
      regulation:
        "Percepatan target bauran energi bersih, lelang proyek EBT, standar TKDN/rantai pasok, serta regulasi interkoneksi jaringan listrik (grid).",
      technology:
        "Integrasi solar PV skala utilitas dengan Battery Energy Storage Systems (BESS), smart grid, dan analitik peramalan beban/intermitensi.",
      keyRisks: [
        "Hambatan integrasi jaringan (grid bottleneck), perizinan lahan, dan keterlambatan proyek",
        "Ketergantungan rantai pasok komponen global dan biaya pendanaan proyek",
        "Persaingan talenta engineering EBT dan manajemen proyek EPC",
      ],
    },
    workforceImplications: {
      capacity:
        "Fase pertumbuhan agresif membutuhkan skalabilitas tim pengembangan proyek (project development & engineering) seiring ekspansi kapasitas pembangkit.",
      fixedVsVariable:
        "Gunakan struktur inti (project finance, grid engineering, O&M strategis) sebagai fixed HC dan tim konstruksi/EPC berbasis proyek sebagai kapasitas variabel.",
      productivityLens:
        "Revenue/HC pada fase ekspansi EBT cenderung meningkat bertahap saat aset baru mulai beroperasi komersial (COD), bukan instan saat fase pembangunan.",
      capabilityRisks: [
        "Kelangkaan engineer integrasi grid, spesialis BESS/storage, dan SCADA/asset performance",
        "Kapabilitas project finance, negosiasi PPA, dan manajemen risiko rantai pasok EPC",
        "Kesiapan tim O&M yang tersebar secara geografis",
      ],
    },
    uncertaintyNotes:
      "Proyeksi IEA Renewables 2025 (Okt 2025) bergantung pada kecepatan ekspansi jaringan transmisi, stabilitas kerangka regulasi tarif/lelang, dan biaya modal hingga 2030.",
  },
  {
    sourceCode: "WB_CMO_OCT_2026_TRADING",
    outlookIndustry: "Trading",
    publisher: "World Bank",
    publisherCategory: "MULTILATERAL",
    reportTitle: "Commodity Markets Outlook, October 2026",
    publicationDate: "2026-10-29",
    sourceUrl: "https://hdl.handle.net/10986/45735",
    outlookHorizon: "2026–2028 (partial 2027–2029; 2029 requires scenario extension)",
    macroSignals: {
      demand:
        "Volume perdagangan energi dan komoditas tetap aktif namun makin terfragmentasi oleh pergeseran rute pasok dan kebijakan perdagangan kawasan.",
      pricingOrCommodity:
        "Spread perdagangan dan margin logistik dipengaruhi volatilitas harga komoditas, tarif pengapalan, serta manajemen risiko hedging.",
      regulation:
        "Kepatuhan sanksi/perdagangan internasional, ketentuan ekspor-impor energi, dan persyaratan dokumentasi asal/emisi komoditas.",
      technology:
        "Platform analitik pasar real-time, optimasi rute logistik/vessel, dan sistem manajemen risiko perdagangan (ETRM/CTRM).",
      keyRisks: [
        "Disrupsi rantai pasok, volatilitas tarif angkutan, dan risiko counterparty/kredit",
        "Kompresi spread perdagangan saat pasar komoditas stabil atau oversupply",
        "Kompleksitas kepatuhan perdagangan lintas negara",
      ],
    },
    workforceImplications: {
      capacity:
        "Bisnis trading umumnya lean (HC ramping, nilai transaksi besar), sehingga kualitas keputusan komersial & manajemen risiko jauh lebih krusial daripada volume HC.",
      fixedVsVariable:
        "Menjaga organisasi inti yang ramping dengan dukungan kemitraan logistik eksternal agar biaya tetap terkendali saat volume berfluktuasi.",
      productivityLens:
        "Revenue/HC pada bisnis trading secara natural sangat tinggi karena mencatat nilai jual komoditas (gross revenue), sehingga tidak setara untuk dibandingkan dengan sektor jasa/pendidikan (Rule 3).",
      capabilityRisks: [
        "Keterbatasan talenta market intelligence, commodity risk management/hedging, dan structured trade finance",
        "Ketergantungan pada individu kunci (key-person risk) di fungsi komersial",
        "Kebutuhan kompetensi compliance perdagangan & analitik logistik digital",
      ],
    },
    uncertaintyNotes:
      "Cakupan proyeksi World Bank CMO Okt 2026 berfokus hingga 2028 dengan ketidakpastian geopolitik tinggi; implikasi 2029 sebaiknya dibahas sebagai skenario bersama SWP Sr Expert.",
  },
  {
    sourceCode: "OECD_EAG_2026_EDUCATION",
    outlookIndustry: "Education",
    publisher: "Organisation for Economic Co-operation and Development (OECD)",
    publisherCategory: "MULTILATERAL",
    reportTitle: "Education at a Glance 2026",
    publicationDate: "2026-09-29",
    sourceUrl: "https://www.oecd.org/en/publications/education-at-a-glance-2026_b4968bbc-en.html",
    outlookHorizon: "2026–2029",
    macroSignals: {
      demand:
        "Permintaan pendidikan tinggi vokasi dan akademik semakin terarah pada relevansi pasar kerja, keterampilan digital/STEM, dan pembelajaran sepanjang hayat (lifelong learning/upskilling).",
      pricingOrCommodity:
        "Struktur pendapatan pendidikan berbasis jumlah mahasiswa, program kemitraan industri, dan hibah/riset — bersifat stabil namun sensitif terhadap daya beli dan akreditasi.",
      regulation:
        "Standar akreditasi perguruan tinggi, rasio dosen-mahasiswa, kualifikasi akademik/profesi pengajar, dan penyelarasan kurikulum dengan kebutuhan industri.",
      technology:
        "Integrasi AI generatif dalam pembelajaran, platform hybrid/online learning, laboratorium simulasi digital, dan micro-credentials.",
      keyRisks: [
        "Ketidaksesuaian kurikulum dengan perubahan cepat kebutuhan kompetensi industri",
        "Persaingan menarik mahasiswa dan dosen/praktisi berkualitas di bidang STEM & digital",
        "Tekanan biaya operasional dan pemutakhiran fasilitas laboratorium",
      ],
    },
    workforceImplications: {
      capacity:
        "Kapasitas tenaga pendidik (dosen/instruktur) terikat oleh standar rasio dosen-mahasiswa dan kebutuhan program studi baru.",
      fixedVsVariable:
        "Kombinasi dosen tetap (kualitas akademik & akreditasi) dengan dosen praktisi industri/visiting lecturer (variabel) untuk menjaga relevansi kurikulum.",
      productivityLens:
        "Revenue/HC sektor pendidikan secara struktural paling rendah di antara 8 industri karena sifat layanan padat interaksi dan rasio akademik — tidak boleh dibandingkan dengan tambang/trading untuk MPP (Rule 3).",
      capabilityRisks: [
        "Kesenjangan kapabilitas pedagogi digital, pemanfaatan AI secara etis, dan pengajaran berbasis proyek industri",
        "Kebutuhan dosen berkualifikasi lanjut (S2/S3 & sertifikasi profesi) untuk mempertahankan akreditasi",
        "Penguatan kapabilitas kemitraan industri dan komersialisasi program vokasi/upskilling",
      ],
    },
    uncertaintyNotes:
      "OECD Education at a Glance 2026 (Sep 2026) menyediakan benchmark internasional; implementasi di Indonesia tetap sangat ditentukan kebijakan nasional pendidikan tinggi, akreditasi, dan demografi pendaftar lokal.",
  },
];
