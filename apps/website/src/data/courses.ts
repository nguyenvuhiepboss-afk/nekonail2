import type { CourseOverview, FaqItem, Locale, LocalizedText } from './types';

export const COURSE_OVERVIEW: CourseOverview = {
  audienceGroups: [
    {
      title: {
        vi: "Chưa từng cầm cọ",
        en: "Never held a brush",
        ko: "네일이 처음인 분",
        ja: "まったくの初心者",
      },
      description: {
        vi: "Bạn mới tìm hiểu và muốn một nơi hướng dẫn chậm rãi, bắt đầu từ cách cầm dụng cụ và xử lý nền móng sạch trước khi lên màu.",
        en: "Start with how to hold your tools and gently prep your nails before applying color.",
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
        en: "If your gel lifts or goes on too thick, learn a simple routine for neat, even layers at home.",
        ko: "집에서 해봤지만 금방 들뜨거나 두꺼워져서, 오래가는 깔끔한 순서를 익히고 싶은 분.",
        ja: "セルフで試してもすぐ浮いたり厚くなったりして、きれいな手順を知りたい方。",
      },
    },
    {
      title: {
        vi: "Muốn theo nghề có gu",
        en: "Exploring nail art as a career",
        ko: "네일 아티스트를 꿈꾸는 분",
        ja: "ネイルを仕事にしたい方",
      },
      description: {
        vi: "Bạn hướng tới phong cách Hàn - Nhật đáng yêu, tỉ mỉ và muốn rèn kỹ năng phối màu thạch, chất liệu cùng bố cục thoáng mắt.",
        en: "Develop an eye for sheer colors, textures and the spaces between details in Korean and Japanese nail art.",
        ko: "한·일 감성 네일을 좋아하고, 투명한 컬러 조합과 여백을 살린 아트를 배우고 싶은 분.",
        ja: "韓国や日本のネイルが好きで、シアーカラーや余白を生かしたデザインを学びたい方。",
      },
    },
  ],
  tracks: [
    {
      id: "personal",
      title: {
        vi: "Tự làm móng cá nhân",
        en: "Nail art for yourself",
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
        en: "Foundations for aspiring nail artists",
        ko: "네일 아티스트 입문",
        ja: "ネイリストを目指す方の基礎",
      },
      description: {
        vi: "Đi sâu từ làm sạch nền móng, tạo phom cân đối đến kỹ thuật màu thạch nhiều lớp, phối chất liệu và tư duy thiết kế theo cá tính từng khách.",
        en: "Practice nail prep, shaping and layering sheer gel. Learn to combine textures and plan designs around a client’s preferences.",
        ko: "기초 케어와 모양 잡기부터 시럽 젤 겹쳐 바르기, 소재 조합, 고객 취향에 맞춘 디자인 구성까지 연습합니다.",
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
        en: "Thin coats of sheer gel",
        ko: "얇고 투명한 시럽 젤",
        ja: "ジェルを薄く重ねて透明感を出す",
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
      title: { vi: "Học từ thiết kế thật", en: "Learn from studio designs", ko: "스튜디오 디자인에서 배우기", ja: "サロンのデザインから学ぶ" },
      description: {
        vi: "Xem các mẫu thật của Neko để tham khảo cách phối màu thạch, ánh xà cừ và nét vẽ mảnh.",
        en: "Use Neko Nail’s designs for inspiration on how to combine sheer colors, pearly finishes and fine details.",
        ko: "네코 네일의 실제 디자인을 보며 시럽 컬러, 자개빛, 섬세한 선을 조합하는 방법을 살펴보세요.",
        ja: "サロンの実例を見ながら、シアーカラーやシェルの輝き、細いラインの合わせ方を考えます。",
      },
    },
    {
      title: { vi: "Tập kỹ từng thao tác", en: "Focus on one technique at a time", ko: "한 단계씩 연습하기", ja: "一つずつ丁寧に練習" },
      description: {
        vi: "Từ góc đặt cọ đến lượng gel và bố cục, mỗi bước có một chi tiết cụ thể để bạn quan sát và luyện lại.",
        en: "Pay attention to brush angle, gel thickness and spacing as you practice each step.",
        ko: "붓의 각도, 젤의 두께, 디자인의 여백을 살피며 한 단계씩 연습해 보세요.",
        ja: "筆の角度やジェルの厚み、余白のバランスを意識して練習します。",
      },
    },
    {
      title: { vi: "Bắt đầu bằng một cuộc trò chuyện", en: "Start with a conversation", ko: "부담 없이 상담부터", ja: "気軽に相談から" },
      description: {
        vi: "Nhắn Neko về mẫu bạn thích và mục tiêu của bạn để cùng chọn hướng bắt đầu.",
        en: "Tell us what you’d like to make and why you want to learn. We can help you choose where to start.",
        ko: "좋아하는 디자인과 배우고 싶은 이유를 알려주시면 어디부터 시작하면 좋을지 함께 이야기해요.",
        ja: "好みのデザインや学びたいことをお聞かせください。始め方を一緒に考えましょう。",
      },
    },
  ],
  trialSteps: [
    {
      step: 1,
      title: { vi: "Chọn kênh bạn tiện nhắn", en: "Choose where to message us", ko: "편한 채널 선택하기", ja: "連絡しやすい窓口を選ぶ" },
      description: {
        vi: "Chọn Facebook, Instagram hoặc Threads để nhắn Neko.",
        en: "Message Neko on Facebook, Instagram or Threads.",
        ko: "Facebook, Instagram, Threads 중 편한 채널로 메시지를 보내주세요.",
        ja: "Facebook、Instagram、Threadsのいずれかからメッセージをお送りください。",
      },
    },
    {
      step: 2,
      title: { vi: "Trao đổi hướng học", en: "Talk through your options", ko: "배울 내용 상담하기", ja: "学び方を相談する" },
      description: {
        vi: "Cho Neko biết bạn đã từng làm móng chưa và muốn tập trung vào kỹ thuật nào.",
        en: "Tell us about your experience and the techniques you want to focus on.",
        ko: "네일 경험과 집중해서 배우고 싶은 기술을 알려주세요.",
        ja: "ネイルの経験や、練習したい技術を教えてください。",
      },
    },
    {
      step: 3,
      title: { vi: "Hỏi về buổi ghé studio", en: "Ask about visiting the studio", ko: "스튜디오 방문 문의하기", ja: "スタジオ見学について聞く" },
      description: {
        vi: "Nếu muốn xem không gian tại 11 ngõ 95 Chùa Bộc, hãy nhắn Neko trước khi ghé.",
        en: "If you’d like to see the studio at 11 ngõ 95 Chùa Bộc, message us before you visit.",
        ko: "11 ngõ 95 Chùa Bộc에 있는 스튜디오를 둘러보고 싶다면 방문 전에 메시지를 보내주세요.",
        ja: "11 ngõ 95 Chùa Bộcのスタジオを見学したい方は、来店前にメッセージでご相談ください。",
      },
    },
  ],
  photoSlots: [
    {
      id: "classroom",
      label: {
        vi: "Ảnh không gian lớp học",
        en: "Classroom photo",
        ko: "수업 공간 사진",
        ja: "レッスンスペースの写真",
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
        vi: "Ảnh buổi thực hành",
        en: "Hands-on practice photo",
        ko: "실습 현장 사진",
        ja: "実習風景の写真",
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
        vi: "Ảnh thành phẩm học viên",
        en: "Student nail art photo",
        ko: "수강생 작품 사진",
        ja: "受講生の作品写真",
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
    "sessionCount",
    "sessionDuration",
    "classSize",
    "schedule",
    "trialPolicy",
    "deferralPolicy",
  ]
};

export const COURSE_PENDING_NOTE: LocalizedText = {
  vi: "Nhắn Neko Nail để được tư vấn hướng học và hỏi lịch phù hợp.",
  en: "Message Neko Nail to discuss your learning goals and ask about availability.",
  ko: "네코 네일에 메시지를 보내 배우고 싶은 내용과 가능한 일정을 문의해 주세요.",
  ja: "学びたい内容や日程は、Neko Nailへメッセージでご相談ください。",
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
      vi: "Được. Bạn có thể bắt đầu từ những thao tác cơ bản. Neko đi chậm ở phần xử lý nền móng, cầm cọ và tán gel đều trước khi chuyển sang vẽ họa tiết.",
      en: "Yes. You can start with the basics. We take our time with nail prep, brush handling, and even gel layering before moving on to art.",
      ko: "네, 기본 동작부터 차근차근 배울 수 있어요. 케어, 붓 잡기, 고른 젤 바르기부터 천천히 익힌 뒤 아트로 넘어갑니다.",
      ja: "はい。基本の動作から始められます。ケアや筆使い、均一な塗り方からゆっくり進めます。",
    },
  },
  {
    id: "course-contact",
    question: {
      vi: "Mình có thể hỏi về lớp học ở đâu?",
      en: "How can I ask about classes?",
      ko: "수업은 어디로 문의하면 되나요?",
      ja: "レッスンについてはどこに相談できますか？",
    },
    answer: {
      vi: "Chọn Facebook, Instagram hoặc Threads bên dưới để nhắn Neko về hướng học và lịch phù hợp.",
      en: "Message Neko Nail on Facebook, Instagram or Threads to talk about what you’d like to learn and ask about availability.",
      ko: "아래 Facebook, Instagram, Threads 중 편한 채널로 배우고 싶은 내용과 가능한 일정을 문의해 주세요.",
      ja: "下のFacebook、Instagram、Threadsのいずれかから、学びたい内容や日程をご相談ください。",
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

type CoursePageCopy = Record<
  'eyebrow' | 'practiceLink' | 'audienceTitle' | 'trackTitle' | 'trackContact' |
  'practiceTitle' | 'photosTitle' | 'studioTitle' | 'contactTitle' | 'faqTitle' |
  'finalTitle' | 'finalDescription',
  string
>;

export const COURSE_PAGE_COPY: Record<Locale, CoursePageCopy> = {
  vi: {
    eyebrow: 'Lớp học nail · Chùa Bộc, Hà Nội',
    practiceLink: 'Xem nội dung thực hành',
    audienceTitle: 'Bạn muốn học nail để làm gì?',
    trackTitle: 'Hai hướng học theo mục tiêu',
    trackContact: 'Hỏi Neko về hướng học này',
    practiceTitle: 'Ba chặng thực hành nền tảng',
    photosTitle: 'Buổi học và bài thực hành',
    studioTitle: 'Học từ cách Neko làm nail',
    contactTitle: 'Ba bước để bắt đầu cùng Neko',
    faqTitle: 'Câu hỏi thường gặp',
    finalTitle: 'Bạn muốn thử sức với nail art?',
    finalDescription: 'Nhắn Neko về mẫu bạn thích hoặc kỹ thuật muốn học để được tư vấn hướng bắt đầu.',
  },
  en: {
    eyebrow: 'Nail classes · Chùa Bộc, Hanoi',
    practiceLink: 'See what you’ll practice',
    audienceTitle: 'What would you like to learn?',
    trackTitle: 'Two ways to learn',
    trackContact: 'Ask Neko about this path',
    practiceTitle: 'Three stages of hands-on practice',
    photosTitle: 'Classroom practice and student work',
    studioTitle: 'Learn from Neko Nail’s approach',
    contactTitle: 'Three steps to get started',
    faqTitle: 'Frequently asked questions',
    finalTitle: 'Ready to try nail art?',
    finalDescription: 'Send us a design you love or tell us what you’d like to learn. We’ll help you find a place to start.',
  },
  ko: {
    eyebrow: '네일 수업 · 하노이 쭈아복',
    practiceLink: '실습 내용 보기',
    audienceTitle: '어떤 네일을 배우고 싶으세요?',
    trackTitle: '목표에 맞는 두 가지 과정',
    trackContact: '이 과정 문의하기',
    practiceTitle: '기초를 다지는 세 단계 실습',
    photosTitle: '실습 현장과 수강생 작품',
    studioTitle: '네코 네일의 작업 방식에서 배우기',
    contactTitle: '네코와 함께 시작하는 세 단계',
    faqTitle: '자주 묻는 질문',
    finalTitle: '네일 아트에 도전해 보고 싶으세요?',
    finalDescription: '좋아하는 디자인이나 배우고 싶은 기술을 알려주세요. 어디부터 시작하면 좋을지 함께 이야기해요.',
  },
  ja: {
    eyebrow: 'ネイルレッスン · ハノイ、チュアボック',
    practiceLink: '練習内容を見る',
    audienceTitle: 'どんなネイルを学びたいですか？',
    trackTitle: '目的に合わせた2つの学び方',
    trackContact: 'このコースについて相談する',
    practiceTitle: '基礎を身につける3つのステップ',
    photosTitle: '実習風景と受講生の作品',
    studioTitle: 'Neko Nailの技法から学ぶ',
    contactTitle: 'ご相談からスタートまでの3ステップ',
    faqTitle: 'よくある質問',
    finalTitle: 'ネイルアートを始めてみませんか？',
    finalDescription: '好きなデザインや練習したい技術をお聞かせください。始め方を一緒に考えましょう。',
  },
};
