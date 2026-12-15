/**
 * idphoto 六语言字典（en/zh/ja/ko/fr/de）
 *
 * 覆盖：规格名 sizes、分组名 groups、底色 bgs、纸张 papers、
 *       工具 UI 核心 ui、GeoIP 预选 geo。
 * HTML 静态文案在各语言版 index.html 内直接书写；此处只管 JS 动态渲染。
 */

export const I18N = {
  ar: {
    sizes: { india_oci: 'بطاقة OCI الهندية', mexico_carnet: 'المكسيك 4×4', brazil_3x4: 'البرازيل 3×4', russia_3x4: 'روسيا 3.5×4.5', custom: 'مخصص', custom_sub: 'بكسلاتك' },
    groups: { common: 'شائع', intl: 'جوازات وتأشيرات', latam: 'أمريكا اللاتينية / روسيا' },
    bgs: { white: 'خلفية بيضاء', blue: 'خلفية زرقاء', red: 'خلفية حمراء', custom: 'لون مخصص' },
    ui: { custom: 'مخصص', progress: 'جارٍ المعالجة…', ready: 'تم', download: 'تنزيل', reset: 'إعادة تعيين' },
    geo: { hint: (country) => `تم اختيار مقاس ${country} — يمكنك تغييره أدناه في أي وقت.`, fallback: 'اختر المقاس المناسب أدناه.' },
  },

  en: {
    sizes: {
      one_inch: '1-inch', two_inch: '2-inch', small_one: 'Small 1-inch', big_one: 'Large 1-inch',
      social_security: 'Social Security', driver_license: 'Driver License (CN)', teacher_cert: 'Teacher Cert', student_id: 'Student ID',
      passport: 'China Passport', us_visa: 'US Passport / Visa', japan_visa: 'Japan Visa', schengen_visa: 'Schengen Visa', hk_macau: 'HK/Macau Permit',
      dv_lottery: 'DV Lottery', canada: 'Canada', uk_passport: 'UK Passport', india_passport: 'India Passport',
      japan_passport: 'Japan Passport', japan_visa_sq: 'Japan Visa 45×45', korea_visa: 'Korea Visa',
      thailand_visa: 'Thailand Visa', vietnam_visa: 'Vietnam Visa', australia: 'Australia', philippines: 'Philippines',
      india_oci: 'India OCI Card', india_visa_digital: 'India e-Visa (Digital)',
      mexico_carnet: 'Mexico 4×4', brazil_3x4: 'Brazil 3×4', russia_3x4: 'Russia 3.5×4.5',
      custom: 'Custom', custom_sub: 'your pixels',
    },
    groups: { common: 'Popular', cert: 'China Certificates', visa: 'Visas', intl: 'Passport & Visa', latam: 'Latin America / Russia' },
    bgs: { white: 'White', blue: 'Blue', red: 'Red', custom: 'Custom color' },
    papers: { six: '4×6 print', five: '5-inch paper', a4: 'A4 sheet' },
    ui: {
      no_face: 'No face detected. Please upload a clear, front-facing photo of a person.',
      e_format: 'Please upload a photo in JPG, PNG or WebP format.',
      e_size: 'Photo exceeds the {max}MB limit, please compress it first.',
      custom: 'Custom', progress: 'Processing…', ready: 'Ready',
      reset: 'Reset', restart: 'Start over',
      downloadSingle: 'Download photo', downloadLayout: 'Download print sheet',
      batch: 'Batch', batchZip: 'Download ZIP', batchClear: 'Clear queue', batchBack: 'Re-upload',
      meta: (mm, w, h) => `${mm} · ${w}×${h}px`,
    },
    geo: {
      hint: (country) => `${country} preset selected — you can change it below anytime.`,
      fallback: 'Tip: pick your country below.',
    },
  },

  zh: {
    sizes: {
      one_inch: '一寸', two_inch: '二寸', small_one: '小一寸', big_one: '大一寸',
      social_security: '社保卡', driver_license: '驾驶证', teacher_cert: '教师资格证', student_id: '学生证',
      passport: '护照/签证', us_visa: '美国签证', japan_visa: '日本签证', schengen_visa: '申根签证', hk_macau: '港澳通行证',
      dv_lottery: '绿卡抽签', canada: '加拿大', uk_passport: '英国护照', india_passport: '印度护照',
      japan_passport: '日本护照', japan_visa_sq: '日本签证45×45', korea_visa: '韩国签证',
      thailand_visa: '泰国签证', vietnam_visa: '越南签证', australia: '澳大利亚', philippines: '菲律宾',
      india_oci: '印度OCI卡',
      india_visa_digital: '印度电子签',
      mexico_carnet: '墨西哥4×4',
      brazil_3x4: '巴西3×4',
      russia_3x4: '俄罗斯3.5×4.5',
      custom: '自定义', custom_sub: '自定像素',
    },
    groups: { common: '常用', cert: '证件', visa: '签证', intl: '国际护照/签证', latam: '拉美/俄罗斯' },
    bgs: { white: '白底', blue: '蓝底', red: '红底', custom: '自定义颜色' },
    papers: { six: '6寸相纸', five: '5寸相纸', a4: 'A4纸' },
    ui: {
      no_face: '未检测到人脸：请上传包含人脸的清晰正面照片',
      e_format: '请上传 JPG、PNG 或 WebP 格式的照片',
      e_size: '照片不能超过 {max}MB，请压缩后再上传',
      custom: '自定义', progress: '正在处理…', ready: '完成',
      reset: '重置', restart: '重新开始',
      downloadSingle: '下载证件照', downloadLayout: '下载排版打印版',
      batch: '批量', batchZip: '打包下载 ZIP', batchClear: '清空队列', batchBack: '重新上传',
      meta: (mm, w, h) => `${mm} · ${w}×${h} 像素`,
    },
    geo: {
      hint: (country) => `已为你预选 ${country} 规格，下方可随时调整。`,
      fallback: '提示：在下方选择你需要的规格。',
    },
  },

  ja: {
    sizes: {
      one_inch: '1インチ', two_inch: '2インチ', small_one: '小1インチ', big_one: '大1インチ',
      social_security: '社保カード', driver_license: '運転免許証', teacher_cert: '教員資格', student_id: '学生証',
      passport: '中国パスポート', us_visa: '米国パスポート/ビザ', japan_visa: '日本ビザ', schengen_visa: 'シェンゲンビザ', hk_macau: '港澳パス',
      dv_lottery: 'DV抽選', canada: 'カナダ', uk_passport: '英国パスポート', india_passport: 'インドパスポート',
      japan_passport: '日本パスポート', japan_visa_sq: '日本ビザ45×45', korea_visa: '韓国ビザ',
      thailand_visa: 'タイビザ', vietnam_visa: 'ベトナムビザ', australia: 'オーストラリア', philippines: 'フィリピン',
      india_oci: 'インドOCIカード',
      india_visa_digital: 'インド電子ビザ',
      mexico_carnet: 'メキシコ4×4',
      brazil_3x4: 'ブラジル3×4',
      russia_3x4: 'ロシア3.5×4.5',
      custom: 'カスタム', custom_sub: '自由サイズ',
    },
    groups: { common: 'よく使う', cert: '中国証明書', visa: 'ビザ', intl: 'パスポート・ビザ', latam: '中南米/ロシア' },
    bgs: { white: '白背景', blue: '青背景', red: '赤背景', custom: '自由色' },
    papers: { six: '6インチ台紙', five: '5インチ台紙', a4: 'A4用紙' },
    ui: {
      no_face: '顔が検出されませんでした。人物が写った鮮明な正面の写真をアップロードしてください。',
      e_format: 'JPG・PNG・WebP 形式の写真をアップロードしてください。',
      e_size: `写真が {max}MB を超えています。圧縮してからアップロードしてください。`,
      custom: 'カスタム', progress: '処理中…', ready: '完了',
      reset: 'リセット', restart: '最初から',
      downloadSingle: '証明写真を保存', downloadLayout: '印刷用を保存',
      batch: '一括', batchZip: 'ZIPで保存', batchClear: 'クリア', batchBack: '再アップ',
      meta: (mm, w, h) => `${mm} · ${w}×${h}px`,
    },
    geo: {
      hint: (country) => `${country}の規格を選択しました。下でいつでも変更できます。`,
      fallback: 'ヒント：下から必要な規格を選んでください。',
    },
  },

  ko: {
    sizes: {
      one_inch: '1인치', two_inch: '2인치', small_one: '소 1인치', big_one: '대 1인치',
      social_security: '사회보험', driver_license: '면허증', teacher_cert: '교사자격', student_id: '학생증',
      passport: '중국 여권', us_visa: '미국 여권/비자', japan_visa: '일본 비자', schengen_visa: '솅겐 비자', hk_macau: '홍콩/마카오',
      dv_lottery: 'DV 추첨', canada: '캐나다', uk_passport: '영국 여권', india_passport: '인도 여권',
      japan_passport: '일본 여권', japan_visa_sq: '일본 비자 45×45', korea_visa: '한국 비자',
      thailand_visa: '태국 비자', vietnam_visa: '베트남 비자', australia: '호주', philippines: '필리핀',
      india_oci: '인도 OCI 카드',
      india_visa_digital: '인도 전자비자',
      mexico_carnet: '멕시코 4×4',
      brazil_3x4: '브라질 3×4',
      russia_3x4: '러시아 3.5×4.5',
      custom: '사용자 지정', custom_sub: '직접 입력',
    },
    groups: { common: '자주 사용', cert: '중국 증명서', visa: '비자', intl: '여권 · 비자', latam: '중남미/러시아' },
    bgs: { white: '흰 배경', blue: '파란 배경', red: '빨간 배경', custom: '사용자 색' },
    papers: { six: '6인치 인화지', five: '5인치 인화지', a4: 'A4 용지' },
    ui: {
      no_face: '얼굴이 감지되지 않았습니다. 인물이 잘 보이는 정면 사진을 업로드해 주세요.',
      e_format: 'JPG, PNG 또는 WebP 형식의 사진을 업로드해 주세요.',
      e_size: `사진이 {max}MB를 초과합니다. 압축 후 다시 시도해 주세요.`,
      custom: '사용자 지정', progress: '처리 중…', ready: '완료',
      reset: '초기화', restart: '처음으로',
      downloadSingle: '사진 저장', downloadLayout: '인쇄용 저장',
      batch: '일괄', batchZip: 'ZIP 저장', batchClear: '지우기', batchBack: '다시 업로드',
      meta: (mm, w, h) => `${mm} · ${w}×${h}px`,
    },
    geo: {
      hint: (country) => `${country} 규격을 선택했습니다. 아래에서 언제든 변경할 수 있습니다.`,
      fallback: '팁: 아래에서 필요한 규격을 선택하세요.',
    },
  },

  fr: {
    sizes: {
      one_inch: '1 pouce', two_inch: '2 pouces', small_one: 'Petit 1 pouce', big_one: 'Grand 1 pouce',
      social_security: 'Sécurité sociale', driver_license: 'Permis (CN)', teacher_cert: 'Cert. enseignant', student_id: 'Carte étudiant',
      passport: 'Passeport Chine', us_visa: 'Passeport US / Visa', japan_visa: 'Visa Japon', schengen_visa: 'Visa Schengen', hk_macau: 'Permis HK/Macao',
      dv_lottery: 'DV Lottery', canada: 'Canada', uk_passport: 'Passeport UK', india_passport: 'Passeport Inde',
      japan_passport: 'Passeport Japon', japan_visa_sq: 'Visa Japon 45×45', korea_visa: 'Visa Corée',
      thailand_visa: 'Visa Thaïlande', vietnam_visa: 'Visa Vietnam', australia: 'Australie', philippines: 'Philippines',
      india_oci: 'Carte OCI (Inde)',
      india_visa_digital: 'E-visa Inde',
      mexico_carnet: 'Mexique 4×4',
      brazil_3x4: 'Brésil 3×4',
      russia_3x4: 'Russie 3,5×4,5',
      custom: 'Personnalisé', custom_sub: 'vos pixels',
    },
    groups: { common: 'Populaires', cert: 'Certificats (CN)', visa: 'Visas', intl: 'Passeports & Visas', latam: 'Amérique latine / Russie' },
    bgs: { white: 'Fond blanc', blue: 'Fond bleu', red: 'Fond rouge', custom: 'Couleur libre' },
    papers: { six: 'Tirage 4×6', five: 'Papier 5 pouces', a4: 'Feuille A4' },
    ui: {
      no_face: "Aucun visage détecté. Veuillez télécharger une photo frontale nette d'une personne.",
      e_format: "Veuillez télécharger une photo au format JPG, PNG ou WebP.",
      e_size: `La photo dépasse {max} Mo, veuillez la compresser d'abord.`,
      custom: 'Personnalisé', progress: 'Traitement…', ready: 'Terminé',
      reset: 'Réinitialiser', restart: 'Recommencer',
      downloadSingle: 'Télécharger la photo', downloadLayout: 'Télécharger la planche',
      batch: 'Lot', batchZip: 'Télécharger ZIP', batchClear: 'Vider', batchBack: 'Re-charger',
      meta: (mm, w, h) => `${mm} · ${w}×${h}px`,
    },
    geo: {
      hint: (country) => `Format ${country} sélectionné — modifiable ci-dessous à tout moment.`,
      fallback: 'Astuce : choisissez votre format ci-dessous.',
    },
  },

  de: {
    sizes: {
      one_inch: '1 Zoll', two_inch: '2 Zoll', small_one: 'Klein 1 Zoll', big_one: 'Groß 1 Zoll',
      social_security: 'Sozialversicherung', driver_license: 'Führerschein (CN)', teacher_cert: 'Lehrerzert.', student_id: 'Studentenausweis',
      passport: 'China-Reisepass', us_visa: 'US-Reisepass/Visum', japan_visa: 'Japan-Visum', schengen_visa: 'Schengen-Visum', hk_macau: 'HK/Macao-Pass',
      dv_lottery: 'DV-Lotterie', canada: 'Kanada', uk_passport: 'UK-Reisepass', india_passport: 'Indien-Reisepass',
      japan_passport: 'Japan-Reisepass', japan_visa_sq: 'Japan-Visum 45×45', korea_visa: 'Korea-Visum',
      thailand_visa: 'Thailand-Visum', vietnam_visa: 'Vietnam-Visum', australia: 'Australien', philippines: 'Philippinen',
      india_oci: 'Indien OCI-Karte',
      india_visa_digital: 'Indien E-Visa',
      mexico_carnet: 'Mexiko 4×4',
      brazil_3x4: 'Brasilien 3×4',
      russia_3x4: 'Russland 3,5×4,5',
      custom: 'Benutzerdefiniert', custom_sub: 'eigene Pixel',
    },
    groups: { common: 'Beliebt', cert: 'Zeugnisse (CN)', visa: 'Visa', intl: 'Pässe & Visa', latam: 'Lateinamerika / Russland' },
    bgs: { white: 'Weißer Hintergrund', blue: 'Blauer Hintergrund', red: 'Roter Hintergrund', custom: 'Eigene Farbe' },
    papers: { six: '4×6-Abzug', five: '5-Zoll-Papier', a4: 'A4-Blatt' },
    ui: {
      no_face: 'Kein Gesicht erkannt. Bitte laden Sie ein klares Frontfoto einer Person hoch.',
      e_format: 'Bitte laden Sie ein Foto im JPG-, PNG- oder WebP-Format hoch.',
      e_size: `Das Foto überschreitet {max}MB, bitte zuerst komprimieren.`,
      custom: 'Benutzerdefiniert', progress: 'Verarbeitung…', ready: 'Fertig',
      reset: 'Zurücksetzen', restart: 'Neu beginnen',
      downloadSingle: 'Foto herunterladen', downloadLayout: 'Druckbogen herunterladen',
      batch: 'Stapel', batchZip: 'ZIP herunterladen', batchClear: 'Leeren', batchBack: 'Neu hochladen',
      meta: (mm, w, h) => `${mm} · ${w}×${h}px`,
    },
    geo: {
      hint: (country) => `Format ${country} ausgewählt — unten jederzeit änderbar.`,
      fallback: 'Tipp: Wählen Sie unten Ihr Format.',
    },
  },
};

/** GeoIP 国家码 → 预设 key 映射 */
export const COUNTRY_PRESET = {
  US: 'us_visa', PR: 'us_visa', GU: 'us_visa',
  IN: 'india_passport',
  CA: 'canada',
  GB: 'uk_passport', IE: 'uk_passport',
  DE: 'schengen_visa', FR: 'schengen_visa', IT: 'schengen_visa', ES: 'schengen_visa',
  NL: 'schengen_visa', BE: 'schengen_visa', AT: 'schengen_visa', CH: 'schengen_visa',
  PT: 'schengen_visa', GR: 'schengen_visa', PL: 'schengen_visa', SE: 'schengen_visa',
  NO: 'schengen_visa', DK: 'schengen_visa', FI: 'schengen_visa', CZ: 'schengen_visa',
  JP: 'japan_passport',
  KR: 'korea_visa',
  TH: 'thailand_visa',
  VN: 'vietnam_visa',
  AU: 'australia', NZ: 'australia',
  PH: 'philippines',
  MX: 'mexico_carnet',
  BR: 'brazil_3x4',
  RU: 'russia_3x4',
  IN: 'india_passport',
  SA: 'thailand_visa', AE: 'thailand_visa', QA: 'thailand_visa', KW: 'thailand_visa', BH: 'thailand_visa', OM: 'thailand_visa',
  CN: 'one_inch', HK: 'one_inch', MO: 'one_inch', TW: 'one_inch',
  SG: 'one_inch', MY: 'one_inch',
};

/** GeoIP 国家码 → 展示名（英文兜底，六语言统一用国名避免字典膨胀） */
export const COUNTRY_NAME = {
  US: 'US', IN: 'India', CA: 'Canada', GB: 'UK', DE: 'Germany', FR: 'France', IT: 'Italy', ES: 'Spain',
  NL: 'Netherlands', BE: 'Belgium', AT: 'Austria', CH: 'Switzerland', PT: 'Portugal', GR: 'Greece',
  PL: 'Poland', SE: 'Sweden', NO: 'Norway', DK: 'Denmark', FI: 'Finland', CZ: 'Czechia',
  JP: 'Japan', KR: 'Korea', TH: 'Thailand', VN: 'Vietnam', AU: 'Australia', NZ: 'New Zealand',
  PH: 'Philippines', MX: 'Mexico', BR: 'Brazil', RU: 'Russia',
  SA: 'Saudi Arabia', AE: 'UAE', QA: 'Qatar', KW: 'Kuwait',
  CN: 'China', HK: 'Hong Kong', MO: 'Macau', TW: 'Taiwan', SG: 'Singapore', MY: 'Malaysia',
};

export function dict(lang) {
  return I18N[lang] || I18N.en;
}