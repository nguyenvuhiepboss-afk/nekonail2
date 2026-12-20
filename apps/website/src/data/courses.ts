import type { CourseOverview, FaqItem, LocalizedText } from './types';

export const COURSE_OVERVIEW: CourseOverview = {
  audienceGroups: [
    {
      title: {
        vi: "Chưa từng cầm cọ",
        en: "Never held a brush",
        ko: "완전 처음 시작",
        ja: "まったくの初心者",
      },
      description: {
        vi: "Bạn mới tìm hiểu và muốn một nơi hướng dẫn chậm rãi, bắt đầu từ cách cầm dụng cụ và xử lý nền móng sạch trước khi lên màu.",
        en: "You want slow, clear guidance starting from holding tools and gentle nail prep before touching color.",
        ko: "도구 잡는 법과 깔끔한 기초 케어부터 천천히 배우고 싶은 분.",
        ja: "道具の持ち方と優しいケアから、ゆっくり学びたい方。",
      },
    },
    {
      title: {
        vi: "Muốn tự làm móng tại nhà",
        en: "Want to do your own nails",
        ko: "셀프 네일을 예쁘게",
        ja: "セルフネイルを上達したい",
      },
      description: {
        vi: "Bạn đã thử mua đồ về làm nhưng móng nhanh bong hoặc lớp sơn dày. Bạn cần quy trình gọn, dễ nhớ để tự chăm sóc bàn tay gọn xinh.",
        en: "You tried DIY kits yet gel lifts quickly or looks thick. You want a simple, durable routine you can repeat.",
        ko: "집에서 해봤지만 금방 들뜨거나 두꺼워져서, 오래가는 깔끔한 순서를 익히고 싶은 분.",
        ja: "セルフで試してもすぐ浮いたり厚くなったりして、きれいな手順を知りたい方。",
      },
    },
    {
      title: {
        vi: "Muốn theo nghề có gu",
        en: "Aiming for a stylish career",
        ko: "감성 있는 네일 직업 준비",
        ja: "センスを活かす仕事準備",
      },
      description: {
        vi: "Bạn hướng tới phong cách Hàn - Nhật đáng yêu, tỉ mỉ và muốn rèn kỹ năng phối màu thạch, chất liệu cùng bố cục thoáng mắt.",
        en: "You prefer adorable Korean and Japanese aesthetics and want to train your eye for syrup tones, materials, and airy layouts.",
        ko: "공장식 시술보다 한·일 감성 컬러 조합과 여백 있는 아트를 배우고 싶은 분.",
        ja: "量産型ではなく、シアーカラーや余白のある可愛いアートを仕事にしたい方。",
      },
    },
  ],
  tracks: [
    {
      id: "personal",
      title: {
        vi: "Tự làm móng cá nhân",
        en: "Personal self-nail care",
        ko: "셀프 네일 취미",
        ja: "セルフネイル（趣味）",
      },
      description: {
        vi: "Tập trung vào chăm sóc móng an toàn, sơn gel mỏng mượt và những kiểu phối màu đáng yêu để bạn tự tin làm đẹp cho chính mình.",
        en: "Focus on safe prep, smooth thin gel polish, and adorable combinations you can do comfortably for yourself.",
        ko: "안전한 기초 케어와 얇고 고른 젤, 사랑스러운 컬러 조합으로 나만의 셀프 네일을 완성합니다.",
        ja: "安全なケアと薄く均一なジェル、自分だけの可愛い組み合わせを学びます。",
      },
    },
    {
      id: "career",
      title: {
        vi: "Nền tảng theo nghề",
        en: "Career foundation",
        ko: "네일 직업 기초",
        ja: "プロ志向の基礎",
      },
      description: {
        vi: "Đi sâu từ làm sạch nền móng, tạo phom cân đối đến kỹ thuật màu thạch nhiều lớp, phối chất liệu và tư duy thiết kế theo cá tính từng khách.",
        en: "Go deeper from clean prep and balanced shapes to layered syrup gels, material pairing, and client-ready design thinking.",
        ko: "케어·쉐입부터 시럽 젤 레이어링, 소재 조합, 고객 취향에 맞춘 디자인 사고까지 다집니다.",
        ja: "ケアとフォルムからシアー重ね塗り、素材アレンジ、お客様別のデザイン提案まで学びます。",
      },
    },
  ],
  practiceStages: [
    {
      step: 1,
      title: {
        vi: "Nền móng sạch & phom cân đối",
        en: "Clean prep & balanced shape",
        ko: "깔끔한 케어와 쉐입",
        ja: "丁寧なケアとフォルム",
      },
      description: {
        vi: "Làm sạch da nhẹ tay, giữ bề mặt móng khỏe và dũa phom cân đối để lớp sơn bám đều, mang lại cảm giác thoải mái.",
        en: "Gentle cuticle work, healthy nail surface prep, and balanced shaping so color lays smoothly and feels comfortable.",
        ko: "자극 없는 케어와 균형 잡힌 쉐입 잡기로 컬러가 매끄럽게 올라가도록 준비합니다.",
        ja: "優しいケアと整ったフォルムづくりで、カラーが美しく乗る土台を作ります。",
      },
    },
    {
      step: 2,
      title: {
        vi: "Lớp gel mỏng trong kiểu Hàn - Nhật",
        en: "Thin, luminous Korean/JP gel",
        ko: "얇고 투명한 한·일 젤",
        ja: "薄く透明感ある韓日ジェル",
      },
      description: {
        vi: "Kiểm soát lượng gel, khóa đầu móng và tán màu thạch nhiều lớp sao cho trong trẻo, mọng bóng và giữ nét thanh thoát.",
        en: "Brush control, capping edges, and layering sheer syrup shades for a plump, glossy, airy finish.",
        ko: "젤 양 조절과 엣지 마감, 시럽 컬러 레이어링으로 맑고 통통한 광택을 표현합니다.",
        ja: "ジェル量やエッジの調整、シアーカラーの重ね塗りで透け感あるツヤに仕上げます。",
      },
    },
    {
      step: 3,
      title: {
        vi: "Chất liệu & nét vẽ mang dấu ấn riêng",
        en: "Materials & signature lines",
        ko: "소재와 포인트 라인",
        ja: "素材と繊細なアート",
      },
      description: {
        vi: "Phối ánh trai, xà cừ, loang nhẹ, nét hoa mảnh và cách chừa khoảng thở trên từng ngón để thiết kế đáng yêu và khác biệt.",
        en: "Pair pearl, shell, soft marbling, and fine floral lines with breathing room for a look that feels uniquely yours.",
        ko: "진주, 자개, 부드러운 마블, 얇은 플라워 라인에 여백을 더해 개성 있는 디자인을 완성합니다.",
        ja: "パールやシェル、柔らかなニュアンス、繊細なラインに余白を活かして仕上げます。",
      },
    },
  ],
  studioReasons: [
    {
      title: {
        vi: "Luyện trên gu thẩm mỹ thật",
        en: "Practice on real studio taste",
        ko: "실제 매장 소재로 연습",
        ja: "実際のサロン素材で練習",
      },
      description: {
        vi: "Bảng màu thạch, ánh xà cừ và chất liệu trên Instagram của tiệm chính là chất liệu bạn được làm quen khi học.",
        en: "The syrup colors, shells, and textures you see on our Instagram are the exact aesthetic you practice with.",
        ko: "인스타그램에서 보신 시럽 컬러, 자개, 질감 소재를 그대로 다루며 감각을 익혀요.",
        ja: "Instagramでご覧のシアーカラーやシェルなど、実際の素材を使って感覚を磨きます。",
      },
    },
    {
      title: {
        vi: "Sửa tay trực tiếp từng bước",
        en: "Step-by-step live correction",
        ko: "단계별 즉시 피드백",
        ja: "その場で丁寧に修正",
      },
      description: {
        vi: "Chỉnh từ góc đặt cọ, độ dày lớp gel đến cách giữ bố cục thoáng để bạn tiến bộ rõ sau từng buổi thực hành.",
        en: "We adjust brush angle, gel thickness, and airy composition right at the table so every session shows clear progress.",
        ko: "붓 각도, 젤 두께, 여백 배치를 바로 교정해 매 수업마다 손의 변화를 느낄 수 있어요.",
        ja: "筆の角度やジェルの厚み、余白バランスをその場で調整し、上達を実感できます。",
      },
    },
    {
      title: {
        vi: "Bắt đầu nhẹ nhàng, dễ hỏi",
        en: "Start easy, zero pressure",
        ko: "부담 없이 가볍게 시작",
        ja: "気軽に相談から",
      },
      description: {
        vi: "Bạn có thể nhắn trao đổi mục tiêu hoặc hỏi lịch học thử trực tiếp trước khi quyết định đăng ký khóa dài hơn.",
        en: "Message us your goal or ask about a trial visit before committing to a longer program.",
        ko: "장기 등록 전에 먼저 목표를 나누거나 체험 방문 일정을 편하게 물어보세요.",
        ja: "本登録の前に目標を相談したり、体験訪問についてお気軽にお尋ねください。",
      },
    },
  ],
  trialSteps: [
    {
      step: 1,
      title: {
        vi: "Chọn kênh bạn tiện nhắn",
        en: "Pick your preferred app",
        ko: "편한 채널 선택",
        ja: "お好みのアプリを選択",
      },
      description: {
        vi: "Nhấn Facebook, Instagram hoặc Threads và kể ngắn mục tiêu hiện tại của bạn.",
        en: "Tap Facebook, Instagram, or Threads and briefly share your current goal.",
        ko: "Facebook, Instagram, Threads 중 편한 곳으로 목표를 짧게 알려주세요.",
        ja: "Facebook・Instagram・Threadsから今の目標を軽くお知らせください。",
      },
    },
    {
      step: 2,
      title: {
        vi: "Nhận gợi ý lộ trình & lịch mở lớp",
        en: "Receive roadmap & dates",
        ko: "커리큘럼·일정 안내",
        ja: "内容と日程を受け取る",
      },
      description: {
        vi: "Tiệm gửi nội dung phù hợp, lịch học cập nhật và thông tin học phí để bạn cân nhắc thoải mái.",
        en: "We send suitable content, upcoming dates, and tuition details so you can review comfortably.",
        ko: "맞는 과정 내용, 최신 일정, 수강료 정보를 편하게 검토하실 수 있도록 보내드려요.",
        ja: "目標に合う内容や最新日程、受講料をご案内しますのでゆっくり検討できます。",
      },
    },
    {
      step: 3,
      title: {
        vi: "Ghé tiệm trải nghiệm & học thử",
        en: "Visit & try a session",
        ko: "방문 상담 및 체험",
        ja: "スタジオ見学・体験",
      },
      description: {
        vi: "Sắp xếp buổi ghé studio tại 11 ngõ 95 Chùa Bộc để làm quen không gian trước khi chốt lớp.",
        en: "Arrange a studio visit at 11 ngõ 95 Chùa Bộc to see the space before choosing your class.",
        ko: "11 ngõ 95 Chùa Bộc 스튜디오에 들러 분위기를 보고 최종 결정하세요.",
        ja: "11 ngõ 95 Chùa Bộcのスタジオで雰囲気を見てから決められます。",
      },
    },
  ],
  photoSlots: [
    {
      id: "classroom",
      label: {
        vi: "Vị trí chờ ảnh lớp học",
        en: "Class photo placeholder",
        ko: "수업 사진 자리",
        ja: "レッスン写真予定",
      },
      hint: {
        vi: "Góc bàn thực hành hoặc ảnh cô hướng dẫn học viên tại Neko Nail",
        en: "Studio desk or live instructor guidance photo from Neko Nail",
        ko: "네코 네일 실습 공간 또는 강사 지도 사진 추가 예정",
        ja: "実習スペースや指導風景の写真が入ります",
      },
    },
    {
      id: "live-session",
      label: {
        vi: "Chờ ảnh 1 · Buổi học trực tiếp",
        en: "Photo 1 · Live class",
        ko: "사진 1 · 실습 현장",
        ja: "写真1・実習風景",
      },
      hint: {
        vi: "Khoảnh khắc hướng dẫn chỉnh góc cọ, phom móng tại bàn",
        en: "Close-up of hands-on brush and shape guidance at the desk",
        ko: "실습 테이블에서의 1:1 지도 사진 추가 예정",
        ja: "テーブルでの手元指導の写真が入ります",
      },
    },
    {
      id: "student-work",
      label: {
        vi: "Chờ ảnh 2 · Thành phẩm học viên",
        en: "Photo 2 · Student work",
        ko: "사진 2 · 학생 작품",
        ja: "写真2・生徒作品",
      },
      hint: {
        vi: "Mẫu móng thật do học viên thực hiện sau buổi học",
        en: "Real nail sets completed by students after class",
        ko: "수업 후 학생이 직접 완성한 네일 작품 추가 예정",
        ja: "レッスン後に仕上げた作品写真が入ります",
      },
    },
  ],
  pendingFields: [
    "tuition",
    "sessionCount",
    "sessionDuration",
    "classSize",
    "schedule",
    "trialPolicy",
    "deferralPolicy",
  ]
};

export const COURSE_PENDING_NOTE: LocalizedText = {
  vi: "Ghi chú bản nháp: học phí, số buổi, sĩ số lớp và lịch khai giảng cụ thể sẽ được điền sau khi Neko Nail cung cấp thông tin chính thức cùng ảnh lớp học.",
  en: "Draft note: exact tuition, session count, class size, and upcoming start dates will be added once confirmed with Neko Nail along with real class photos.",
  ko: "초안 메모: 정확한 수강료, 횟수, 정원, 개강 일정은 실제 수업 사진과 함께 확정 후 업데이트됩니다.",
  ja: "下書きメモ：受講料・回数・定員・開講日程は実際のレッスン写真とともに確定後に追記します。"
};

export const COURSE_FAQ: readonly FaqItem[] = [
  {
    id: "first-lesson",
    question: {
      vi: "Không khéo tay hoặc chưa từng cầm cọ có học được không?",
      en: "Can I learn even if I am not steady-handed or never held a brush?",
      ko: "손재주가 없거나 처음이어도 배울 수 있나요?",
      ja: "不器用でも、まったくの初心者でも大丈夫ですか？",
    },
    answer: {
      vi: "Được. Phần lớn người mới đều bắt đầu từ con số 0. Neko đi chậm ở phần xử lý nền móng, cầm cọ và tán gel đều trước khi chuyển sang vẽ họa tiết.",
      en: "Yes. Most beginners start from zero. We take our time with nail prep, brush handling, and even gel layering before moving on to art.",
      ko: "네, 대부분 완전 처음부터 시작하세요. 케어, 붓 잡기, 고른 젤 바르기부터 천천히 익힌 뒤 아트로 넘어갑니다.",
      ja: "はい。多くの方がゼロからスタートされます。ケアや筆使い、均一な塗り方からゆっくり進めます。",
    },
  },
  {
    id: "tuition-and-schedule",
    question: {
      vi: "Làm sao để hỏi lịch học, học phí hoặc đăng ký học thử?",
      en: "How do I check dates, tuition, or request a trial session?",
      ko: "일정·수강료 확인이나 체험 신청은 어떻게 하나요?",
      ja: "日程・受講料や体験レッスンはどう申し込めますか？",
    },
    answer: {
      vi: "Chọn Facebook, Instagram hoặc Threads bên dưới để nhắn trực tiếp cho Neko Nail. Tiệm sẽ gửi thông tin khóa đang mở để bạn tham khảo trước.",
      en: "Choose Facebook, Instagram, or Threads below to message Neko Nail directly and receive current open class details.",
      ko: "아래 Facebook, Instagram, Threads 중 하나로 직접 문의하시면 현재 모집 중인 클래스 정보를 보내드립니다.",
      ja: "下のFacebook・Instagram・Threadsから直接ご連絡いただければ、募集中のレッスン詳細をご案内します。",
    },
    showBookingChips: true
  },
  {
    id: "location-and-hours",
    question: {
      vi: "Tiệm dạy ở đâu và mở cửa khung giờ nào?",
      en: "Where is the studio and what are the hours?",
      ko: "수업 장소와 영업시간은 어떻게 되나요?",
      ja: "場所と営業時間は？",
    },
    answer: {
      vi: "Địa chỉ Neko Nail: 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội. Giờ mở cửa 09:00–19:30.",
      en: "Neko Nail is at 11 ngõ 95 Chùa Bộc, Kim Liên, Hà Nội. Open 09:00–19:30.",
      ko: "하노이 11 ngõ 95 Chùa Bộc, Kim Liên. 영업시간 09:00–19:30.",
      ja: "ハノイ 11 ngõ 95 Chùa Bộc, Kim Liên。営業時間 09:00–19:30。",
    },
  }
];
