window.MarineRawParser = (function () {
  const FISH_KEYWORDS = [
    { name: "우럭", aliases: ["우럭", "개우럭", "애럭"] },
    { name: "광어", aliases: ["광어", "대광어"] },
    { name: "놀래미", aliases: ["놀래미", "놀래기"] },
    { name: "백조기", aliases: ["백조기"] },
    { name: "수조기", aliases: ["수조기"] },
    { name: "쭈꾸미", aliases: ["쭈꾸미", "주꾸미"] },
    { name: "갑오징어", aliases: ["갑오징어", "산란갑오징어"] },
    { name: "문어", aliases: ["문어"] },
    { name: "부시리", aliases: ["부시리", "알부시리"] },
    { name: "방어", aliases: ["방어"] },
    { name: "삼치", aliases: ["삼치", "대삼치", "중삼치"] },
    { name: "참돔", aliases: ["참돔"] },
    { name: "감성돔", aliases: ["감성돔"] },
    { name: "풀치", aliases: ["풀치"] },
    { name: "갈치", aliases: ["갈치"] },
    { name: "고등어", aliases: ["고등어"] },
    { name: "농어", aliases: ["농어", "점농어", "농캐"] },
    { name: "민어", aliases: ["민어"] },
    { name: "대구", aliases: ["대구"] },
    { name: "숭어", aliases: ["숭어"] },
    { name: "쥐치", aliases: ["쥐치"] },
    { name: "양태", aliases: ["양태"] },
    { name: "아나고", aliases: ["아나고", "붕장어"] },
    { name: "장대", aliases: ["장대"] }
  ];

  const SHOP_NAMES = [
    "형제선외기",
    "현제선외기",
    "수원 해피마린",
    "해피마린",
    "픽스마린",
    "코넷마린",
    "금호마린테크",
    "금호마린",
    "폴리마린",
    "바다로요트",
    "아모아몰",
    "이모아몰",
    "피싱앤모터스",
    "선박무선",
    "대신창호산업",
    "제스트보트",
    "제미스보트",
    "스타마린",
    "전파진흥원",
    "마린트레이더스",
    "레이저가공",
    "서지훈 사장",
    "서지훈",
    "서부장",
    "서사장",
    "정부장",
    "변춘석"
  ];

  function parseKoreanMoneyToken(numStr, unit) {
    const clean = Number(String(numStr || "").replace(/,/g, ""));
    if (!Number.isFinite(clean) || clean <= 0) return 0;
    if (unit && unit.startsWith("만")) return Math.round(clean * 10000);
    if (unit === "천원") return Math.round(clean * 1000);
    return Math.round(clean);
  }

  function extractCostsFromLines(lines) {
    let partsCost = 0;
    let laborCost = 0;
    let explicitTotal = 0;

    const moneyRegex = /(\d[\d,]*(?:\.\d+)?)\s*(만원|만|천원|원)/g;

    lines.forEach((line) => {
      const s = line.trim();
      if (!s) return;
      // Ignore fuel costs or vehicle costs unrelated if needed, or selling prices
      if (/판매|매각|입금|중고가|신규\s*\d|견적|수수료|출장|버스출조|후원|찬조|유류|손질/.test(s) && !/총/.test(s)) {
        return;
      }
      // Check total summary line
      const totalMatch = s.match(/총\s*(\d[\d,]*(?:\.\d+)?)\s*(만원|만|원)/);
      if (totalMatch && /총\s*\d|정산|지급|송금/.test(s)) {
        const val = parseKoreanMoneyToken(totalMatch[1], totalMatch[2]);
        if (val > explicitTotal) explicitTotal = val;
      }

      // Line-level breakdown
      const laborLineMatch = s.match(/(?:공임|설치비|대행비)[^0-9]*?(\d[\d,]*(?:\.\d+)?)\s*(만원|만|원)/);
      if (laborLineMatch) {
        laborCost += parseKoreanMoneyToken(laborLineMatch[1], laborLineMatch[2]);
      }

      // Parts / items costs on line (avoid double counting total on same line)
      let match;
      moneyRegex.lastIndex = 0;
      const lineWithoutTotal = s.replace(/총\s*\d[\d,]*(?:\.\d+)?\s*(?:만원|만|원)/g, "");
      while ((match = moneyRegex.exec(lineWithoutTotal)) !== null) {
        const val = parseKoreanMoneyToken(match[1], match[2]);
        if (!val) continue;
        // Skip if this exact value was captured as labor on this line
        const before = lineWithoutTotal.slice(Math.max(0, match.index - 12), match.index);
        if (/(?:공임|설치비|대행비)/.test(before)) continue;
        // Avoid adding unit price * qty both (e.g. "2개 24만원" or "12만원 * 2개 = 24만원")
        if (/=/.test(lineWithoutTotal) && match.index < lineWithoutTotal.indexOf("=")) continue;
        partsCost += val;
      }
    });

    if (explicitTotal > 0 && partsCost === 0 && laborCost === 0) {
      partsCost = explicitTotal;
    } else if (explicitTotal > 0 && partsCost + laborCost < explicitTotal) {
      partsCost = Math.max(partsCost, explicitTotal - laborCost);
    }

    return { partsCost, laborCost };
  }

  function classifyCategory(text) {
    const s = String(text || "");
    if (/트림모터|트림모듈|트림벨트|틸트모터|틸팅센서|울테라|하스윙|하이보|가이드모터|손테라|테로바|Y\s*브라켓|Y브라켓|스티어링\s*모듈/.test(s)) {
      return "trolling";
    }
    if (/어탐|로렌스|허밍버드|헬릭스|헤일로|레이더|HALO|HDS|소나|SS502|무전기|삼영|안테나|블랙박스|웨이포인트|스마트10|포인트원|NMEA/i.test(s)) {
      return "electronics";
    }
    if (/트레일러|트랠러|허브|베어링|텅잭|텅짹|윈치|벙커목|벙커|키롤러|롤러|히치|라쳇바/.test(s)) {
      return "trailer";
    }
    if (/연료|기름통|쭈쭈이|쭉쭉이|유수분리|센딩유닛|게이지|동파이프|동관|숨구멍/.test(s)) {
      return "fuel";
    }
    if (/인산철|딥사이클|배터리|베터리|충전기|서킷브레이커|서킷브레이크|휴즈|퓨즈|전원|배선|단자|전동릴|청등|홍등|청홍등|정박등|스피커|빌지|와이퍼|스위치|앰프|엠프/.test(s)) {
      return "electrical";
    }
    if (/엔진오일|하부오일|기어오일|오일필터|점화플러그|임펠러|써머스탯|아노드|아연|구리스|헬륨|유압유|프롭|프로펠러|스캐그|기어케이블|엑셀레이터|압력밸브|압력벨브|플러싱|메인터넌스/.test(s)) {
      return "engine";
    }
    if (/어창|FRP|선실|유리창|창문|선체|도색|실리콘|티그매트|티크매트|캐스팅\s*다이|케스팅\s*다이|난간|스텐판|스텐바|손잡이|해치|사다리|누수|물고임|물뽕|걸쇠|문짝|워시펌프|도마|아이징글라스/.test(s)) {
      return "hull";
    }
    if (/안전검사|무선국|구명|소화기|해경|비상등/.test(s)) {
      return "safety";
    }
    return "other";
  }

  function detectProvider(text) {
    const s = String(text || "");
    const found = [];
    SHOP_NAMES.forEach((name) => {
      if (s.includes(name) && !found.some((f) => f.includes(name) || name.includes(f))) {
        found.push(name);
      }
    });
    return found.slice(0, 2).join(" / ");
  }

  function extractFishSummary(lines) {
    const text = lines.join("\n");
    const found = [];

    FISH_KEYWORDS.forEach((fish) => {
      for (const alias of fish.aliases) {
        if (!text.includes(alias)) continue;
        // Find snippet with count or weight near fish name
        const re = new RegExp(`(${alias}[^\\n,.()]{0,18}?(?:\\d+(?:\\.\\d+)?\\s*(?:여수|수|마리|kg|키로|짜|갑)|낫마리|다수))`, "i");
        const m = text.match(re);
        if (m) {
          found.push(m[1].trim());
        } else {
          found.push(fish.name);
        }
        break;
      }
    });

    // Deduplicate and format concisely
    const uniq = [];
    found.forEach((item) => {
      if (!uniq.some((u) => u === item)) uniq.push(item);
    });
    if (uniq.length === 0) {
      if (/입질\s*(?:없음|무|전무)|고기\s*없음|꽝/.test(text)) return "조과 없음 (탐사)";
      return "";
    }
    return uniq.slice(0, 4).join(", ");
  }

  function normalizeDateParts(year, month, day) {
    const y = Number(year);
    const m = Number(month);
    const d = Number(day);
    if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) return "";
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }

  function parseDateFromHeader(headerText, fallbackYear) {
    const s = String(headerText || "");
    // YYYY-MM-DD
    const iso = s.match(/(20\d{2})-(\d{1,2})-(\d{1,2})/);
    if (iso) return normalizeDateParts(iso[1], iso[2], iso[3]);

    // 26년 11월 7일 or 2026년 11월 7일 or 11월 7일
    const kor = s.match(/(?:(\d{2,4})\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})(?:\([^)]*\))?(?:일|~|$|\s)/);
    if (kor) {
      const y = kor[1] ? (kor[1].length === 2 ? 2000 + Number(kor[1]) : Number(kor[1])) : Number(fallbackYear || new Date().getFullYear());
      return normalizeDateParts(y, kor[2], kor[3]);
    }

    // 26.11.5 or 26. 11. 5 or 2026.11.5
    const dot = s.match(/(?:^|\s)(\d{2,4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})(?:\b|\s|$)/);
    if (dot) {
      const y = dot[1].length === 2 ? 2000 + Number(dot[1]) : Number(dot[1]);
      return normalizeDateParts(y, dot[2], dot[3]);
    }

    // 26.07 style (year.month only) -> default day 17 or 01
    const ym = s.match(/(?:^|\s)(\d{2,4})\s*\.\s*(\d{1,2})\b/);
    if (ym) {
      const y = ym[1].length === 2 ? 2000 + Number(ym[1]) : Number(ym[1]);
      return normalizeDateParts(y, ym[2], 1);
    }
    return "";
  }

  function extractMaintFromVoyage(voyageObj, bodyLines, rawText) {
    const MAINT_STRONG_RE = /(?:엔진오일|하부오일|기어오일|오일필터|점화플러그|아노드|유수분리기|쭈쭈이|쭉쭉이|연료통\s*청소|연료호스|연료\s*게이지|센딩유닛|트림모터|트림모듈|스티어링|와이퍼|빌지\s*펌프|빌지|서킷브레이커|서킷브레이크|휴즈|퓨즈|전동릴\s*단자|허브\s*베어링|텅잭|텅짹|윈치\s*벨트|윈치\s*밸트|프로펠러|프롭\s*합사|메인터넌스|정비시간\s*초기화|무전기\s*(?:수리|검사)|스텐판|스텐보조판|실리콘|워시펌프|가이드모터|하스윙|하이보|울테라|인산철|배터리\s*교체|베터리\s*교체|스피커\s*선|어탐|소나|헤일로)/;
    const ACTION_RE = /(?:교환|교체|수리|정비|설치|장착|보충|도포|제거|해결|완료|복구|조치|결선|재연결|직결|초기화|리셋|업데이트|송금|구매|주문|매각|판매|\bok\b)/i;

    const maintLines = [];
    let inMaintSection = false;

    bodyLines.forEach((line) => {
      const s = line.trim();
      if (!s) return;
      if (/^[•*※\-]\s*(?:유지보수|정비\s*(?:사항|요청|할\s*사항|내역|필요)|수리\s*확인|일요일.*정비)/.test(s)) {
        inMaintSection = true;
        return;
      }
      if (/^☆/.test(s)) {
        inMaintSection = false;
        return;
      }
      // Exclude pure fishing-gear lines or future planning only without action
      if (/낚시대|파핑대|지깅대|쇼크리더|메탈지그|메탈|버클리|샌드웜|에기|애기|쭈꾸미\s*채비/.test(s) && !/스피커|어탐|단자|펌프|와이퍼/.test(s)) {
        return;
      }
      if (MAINT_STRONG_RE.test(s) && (inMaintSection || ACTION_RE.test(s))) {
        maintLines.push(s.replace(/^[-*•.]\s*/, ""));
      }
    });

    if (maintLines.length === 0) return null;

    const joined = maintLines.join("\n");
    const { partsCost, laborCost } = extractCostsFromLines(maintLines);
    const provider = detectProvider(joined);
    const isShop = Boolean(provider) && !/자가/.test(provider)
      ? true
      : /(?:정비소|공임|의뢰|입고|외주|수리|해피마린|형제선외기|픽스마린|선박무선)/.test(joined) && !/자가\s*정비|직접/.test(joined);

    const category = classifyCategory(joined);
    const firstSummary = maintLines[0].slice(0, 48).replace(/[.,]$/, "");
    const title = maintLines.length > 1
      ? `${firstSummary} 외 ${maintLines.length - 1}건`
      : firstSummary;

    const tagPrefix = voyageObj.code ? `[출항일지 ${voyageObj.code}] ` : `[출항일지 ${voyageObj.date}] `;
    const notes = tagPrefix + maintLines.slice(0, 4).join(" / ");

    return {
      date: voyageObj.date,
      engineHours: voyageObj.engineHours,
      category,
      scheduleId: "",
      title,
      serviceType: isShop ? "shop" : "diy",
      provider: isShop ? (provider || "정비소") : "",
      partsCost,
      laborCost,
      partsUsed: "-",
      notes,
      source: "voyage",
      rawDetail: rawText
    };
  }

  function parseVoyageBlock(rawText, options = {}) {
    const lines = String(rawText || "").split(/\r?\n/);
    const headerLine = (lines[0] || "").trim();
    const fallbackYear = options.fallbackYear || new Date().getFullYear();

    let code = "";
    const headerBody = headerLine.replace(/^■\s*/, "");
    const codeMatch = headerBody.match(/^(\d{2}-\d{1,2}(?:\s*~\s*\d{1,2})?|\d{1,2}(?:\s*~\s*\d{1,2})?)\./);
    const date = parseDateFromHeader(headerBody, fallbackYear);
    const derivedYear = date ? date.slice(0, 4) : String(fallbackYear);

    if (codeMatch) {
      const rawCode = codeMatch[1].replace(/\s+/g, "");
      code = /^\d{2}-/.test(rawCode) ? rawCode : `${derivedYear.slice(-2)}-${rawCode}`;
    }
    if (/시나브로호/.test(headerBody) && code === "26-22") {
      code = "26-22(시나브로호)";
    }

    let tide = "";
    let route = "";
    let crew = "";
    let timeRange = "";
    let distanceKm = null;
    let durationHours = null;
    let engineHours = null;
    let fuelLiters = null;
    let fuelCost = null;
    const bodyLines = [];
    let metaDone = false;

    for (let i = 1; i < lines.length; i++) {
      const rawLine = lines[i];
      const s = rawLine.trim();
      if (!s) {
        if (bodyLines.length > 0 || (route || crew || distanceKm !== null || engineHours !== null)) {
          metaDone = true;
        }
        continue;
      }

      if (!metaDone && s.startsWith("-")) {
        const clean = s.replace(/^-\s*/, "").trim();

        if (/^음\s/.test(clean) || (!tide && /물[,) ]|조금|무시|사리/.test(clean))) {
          tide = clean;
          continue;
        }
        if (/^(?:만조|간조|\d{2}[:;]\d{2}\s*\((?:만조|간조)\))/.test(clean)) {
          tide = tide ? `${tide} · ${clean}` : clean;
          continue;
        }
        if (/^(?:표층)?수온\s*:/.test(clean)) {
          bodyLines.push(rawLine);
          continue;
        }
        if (/^출항지\s*:/.test(clean)) {
          route = clean.replace(/^출항지\s*:\s*/, "").trim();
          continue;
        }
        if (/^동승자\s*:/.test(clean)) {
          crew = clean.replace(/^동승자\s*:\s*/, "").trim();
          continue;
        }
        if (/^(?:출항|출입항)\s*:/.test(clean) || /^\d{1,2}:\d{2}\s*출항/.test(clean) || /^(?:금|토|일|월|화|수|목)\.?\s*\d{1,2}:\d{2}/.test(clean)) {
          timeRange = clean.replace(/^(?:출항|출입항)\s*:\s*/, "").trim();
          continue;
        }
        if (/^운행거리\/시간\s*:/.test(clean)) {
          const dMatch = clean.match(/(\d+(?:\.\d+)?)\s*km/i);
          const hMatch = clean.match(/(\d+(?:\.\d+)?)\s*h/i);
          if (dMatch) distanceKm = Number(dMatch[1]);
          if (hMatch) durationHours = Number(hMatch[1]);
          continue;
        }
        if (/^누적거리\/시간\s*:/.test(clean)) {
          const hMatch = clean.match(/\((\d+(?:\.\d+)?)\s*h\)/i);
          if (hMatch && engineHours === null) engineHours = Number(hMatch[1]);
          continue;
        }
        if (/^(?:엔진\s*)?누적시간\s*:/.test(clean)) {
          const hMatch = clean.match(/([\d,]+(?:\.\d+)?)\s*h/i);
          if (hMatch) engineHours = Number(hMatch[1].replace(/,/g, ""));
          continue;
        }
        if (/^추가주유\s*:|^추가주\d*유\s*:/.test(clean)) {
          const lMatch = clean.match(/(\d+(?:\.\d+)?)\s*(?:리터|L)/i);
          const cManMatch = clean.match(/(\d+(?:\.\d+)?)\s*만\s*원?/);
          const cWonMatch = clean.match(/([\d,]+)\s*원/);
          if (lMatch) fuelLiters = Number(lMatch[1]);
          if (cManMatch) fuelCost = Math.round(Number(cManMatch[1]) * 10000);
          else if (cWonMatch) fuelCost = Number(cWonMatch[1].replace(/,/g, ""));
          continue;
        }
        if (/^런칭서비스/.test(clean) || /^1인\s*런칭/.test(clean)) {
          bodyLines.push(rawLine);
          continue;
        }
        // In 2021 format, crew name line appears without "동승자 :"
        if (!crew && /^[가-힣]{2,4}(?:\s*,\s*[가-힣a-zA-Z0-9() ]+)*,?$/.test(clean)) {
          crew = clean.replace(/,+$/, "").trim();
          continue;
        }
        // In 2021 format, route line sometimes appears as "- 소년단~말도"
        if (!route && /^[가-힣0-9]+~[가-힣0-9~]+$/.test(clean.replace(/\s+/g, ""))) {
          route = clean;
          continue;
        }
      }

      metaDone = true;
      bodyLines.push(rawLine);
    }

    const meaningfulBody = bodyLines
      .map((l) => l.trim())
      .filter((l) => l && !/^[-‐]+$/.test(l));

    const catchSummary = extractFishSummary(meaningfulBody);
    const notes = meaningfulBody
      .slice(0, 4)
      .map((l) => l.replace(/^[-•*]\s*/, ""))
      .join(" / ")
      .slice(0, 260);

    const voyage = {
      code,
      date: date || "",
      tide,
      route: route || "",
      crew: crew || "송금민",
      timeRange,
      distanceKm: Number.isFinite(distanceKm) ? distanceKm : null,
      durationHours: Number.isFinite(durationHours) ? durationHours : null,
      engineHours: Number.isFinite(engineHours) ? engineHours : null,
      fuelLiters: Number.isFinite(fuelLiters) ? fuelLiters : null,
      fuelCost: Number.isFinite(fuelCost) ? fuelCost : null,
      catchSummary,
      notes,
      rawDetail: String(rawText || "").trim()
    };

    const linkedLog = extractMaintFromVoyage(voyage, bodyLines, voyage.rawDetail);
    return { voyage, linkedLog };
  }

  function parseMaintenanceSection(rawText, options = {}) {
    const lines = String(rawText || "").split(/\r?\n/);
    const headerLine = (lines[0] || "").trim();
    const fallbackYear = options.fallbackYear || new Date().getFullYear();

    const headerClean = headerLine.replace(/^\d+[.,]\s*/, "").trim();
    const date = parseDateFromHeader(headerClean, fallbackYear);

    const bodyLines = lines.slice(1).map((l) => l.trim()).filter(Boolean);
    const allLines = [headerClean, ...bodyLines];
    const fullText = allLines.join("\n");

    let engineHours = null;
    const hrMatch = fullText.match(/([\d,]+(?:\.\d+)?)\s*(?:시간|h\b)/i);
    if (hrMatch) {
      const val = Number(hrMatch[1].replace(/,/g, ""));
      if (val >= 10 && val <= 20000) engineHours = val;
    }

    const { partsCost, laborCost } = extractCostsFromLines(allLines);
    const category = classifyCategory(fullText);
    const provider = detectProvider(fullText);
    const isShop =
      Boolean(provider) && !/자가/.test(provider)
        ? true
        : /(?:공임|의뢰|입고|대행|정비소)/.test(fullText) && !/자가\s*정비|직접/.test(fullText);

    // Build crisp title
    const headerWithoutDate = headerClean
      .replace(/^\d{2,4}\s*(?:년|\.)\s*\d{1,2}\s*(?:월|\.)?\s*(?:\d{1,2}일?)?/, "")
      .replace(/\b(?:ok|OK)\b/g, "")
      .trim();
    const firstBullet = bodyLines[0] ? bodyLines[0].replace(/^[-*•]\s*/, "").trim() : "";
    let title = headerWithoutDate && headerWithoutDate.length >= 4 && !/^(?:수원 해피마린|해피마린|픽스마린|형제선외기)$/.test(headerWithoutDate)
      ? headerWithoutDate
      : firstBullet.slice(0, 52);
    if (!title) title = headerClean.slice(0, 52) || "정비 내역";

    // Extract parts summary
    const partHints = [];
    ["엔진오일", "하부오일", "기어오일", "오일필터", "점화플러그", "써머스탯", "기어케이블", "트림모듈", "스티어링 기어", "인산철 배터리", "시동배터리", "와이퍼", "허브 베어링", "유수분리기 필터", "마린 구리스"].forEach((p) => {
      if (fullText.includes(p)) partHints.push(p);
    });

    const notes = bodyLines
      .slice(0, 5)
      .map((l) => l.replace(/^[-*•]\s*/, ""))
      .join("\n")
      .slice(0, 320);

    return {
      date: date || "",
      engineHours,
      category,
      scheduleId: "",
      title,
      serviceType: isShop ? "shop" : "diy",
      provider: isShop ? (provider || "정비소") : "",
      partsCost,
      laborCost,
      partsUsed: partHints.join(", ") || "-",
      notes,
      source: "manual_raw",
      rawDetail: String(rawText || "").trim()
    };
  }

  function splitQuickRawText(rawText, mode = "auto") {
    const text = String(rawText || "").trim();
    if (!text) return { voyageBlocks: [], maintSections: [] };

    const lines = text.split(/\r?\n/);
    const voyageBlocks = [];
    const maintSections = [];

    let curType = null;
    let buf = [];

    function flushBuf() {
      const joined = buf.join("\n").trim();
      if (!joined) {
        buf = [];
        return;
      }
      if (curType === "voyage") voyageBlocks.push(joined);
      else if (curType === "maintenance") maintSections.push(joined);
      buf = [];
    }

    lines.forEach((line) => {
      const isVoyStart = /^\s*■\s*/.test(line) && !/^■\s*바다진주호/.test(line.trim());
      const maintHeaderMatch = line.match(/^(\d+)[.,]\s+(.*)$/);
      const isMaintStart =
        maintHeaderMatch &&
        (mode === "maintenance" ||
          /^\d{2,4}\s*[.\-년]\s*\d{1,2}/.test(maintHeaderMatch[2].trim()) ||
          (curType === "maintenance" && Number(maintHeaderMatch[1]) >= 1 && !/^\s/.test(line)));

      if (mode !== "maintenance" && isVoyStart) {
        flushBuf();
        curType = "voyage";
        buf.push(line);
        return;
      }
      if (mode !== "voyage" && isMaintStart && curType !== "voyage") {
        flushBuf();
        curType = "maintenance";
        buf.push(line);
        return;
      }
      if (mode === "maintenance" && isMaintStart) {
        flushBuf();
        curType = "maintenance";
        buf.push(line);
        return;
      }
      if (!curType) {
        if (mode === "voyage") curType = "voyage";
        else if (mode === "maintenance") curType = "maintenance";
        else if (/출항지|추가주유|운행거리/.test(line)) curType = "voyage";
        else if (/\d{2,4}\.\d{1,2}\.\d{1,2}/.test(line)) curType = "maintenance";
      }
      buf.push(line);
    });
    flushBuf();

    // If mode is forced and no header marker was provided, treat whole input as 1 entry
    if (voyageBlocks.length === 0 && maintSections.length === 0 && text.length > 0) {
      if (mode === "maintenance") maintSections.push(text);
      else if (mode === "voyage" || /출항지|운행거리|추가주유/.test(text)) voyageBlocks.push(text);
      else maintSections.push(text);
    }

    return { voyageBlocks, maintSections };
  }

  function normTextKey(str) {
    return String(str || "")
      .replace(/\s+/g, "")
      .replace(/[^\w가-힣]/g, "")
      .toLowerCase();
  }

  function isDuplicateVoyage(candidate, existingVoyages) {
    if (!candidate) return false;
    const candRawKey = normTextKey((candidate.rawDetail || "").slice(0, 90));
    return (existingVoyages || []).some((v) => {
      if (candidate.date && v.date === candidate.date) {
        if (candidate.code && v.code && candidate.code === v.code) return true;
        if (candRawKey && v.rawDetail && normTextKey(v.rawDetail.slice(0, 90)) === candRawKey) return true;
        if (candidate.timeRange && v.timeRange && candidate.timeRange === v.timeRange) return true;
      }
      return false;
    });
  }

  function isDuplicateLog(candidate, existingLogs) {
    if (!candidate) return false;
    const candTitleKey = normTextKey(candidate.title);
    const candNoteRef = (candidate.notes || "").match(/\[출항일지\s+([^\]]+)\]/);
    return (existingLogs || []).some((l) => {
      if (candidate.date && l.date === candidate.date) {
        if (candNoteRef && l.notes && l.notes.includes(candNoteRef[0])) return true;
        const existTitleKey = normTextKey(l.title);
        if (candTitleKey && existTitleKey && (candTitleKey === existTitleKey || existTitleKey.includes(candTitleKey.slice(0, 12)) || candTitleKey.includes(existTitleKey.slice(0, 12)))) {
          return true;
        }
        if (candidate.rawDetail && l.rawDetail && normTextKey(candidate.rawDetail.slice(0, 80)) === normTextKey(l.rawDetail.slice(0, 80))) {
          return true;
        }
      }
      return false;
    });
  }

  function parseRawTextBatch(rawText, options = {}) {
    const {
      mode = "auto",
      fallbackYear = new Date().getFullYear(),
      boatId = "",
      existingVoyages = [],
      existingLogs = []
    } = options;

    const { voyageBlocks, maintSections } = splitQuickRawText(rawText, mode);
    const parsedVoyages = [];
    const parsedLogs = [];

    voyageBlocks.forEach((block) => {
      const { voyage, linkedLog } = parseVoyageBlock(block, { fallbackYear });
      const vObj = { ...voyage, boatId };
      parsedVoyages.push({
        item: vObj,
        rawText: block.trim(),
        year: vObj.date ? vObj.date.slice(0, 4) : String(fallbackYear),
        isDuplicate: isDuplicateVoyage(vObj, existingVoyages)
      });

      if (linkedLog) {
        const lObj = { ...linkedLog, boatId };
        parsedLogs.push({
          item: lObj,
          rawText: block.trim(),
          docTarget: "voyage",
          year: lObj.date ? lObj.date.slice(0, 4) : String(fallbackYear),
          isDuplicate: isDuplicateLog(lObj, existingLogs)
        });
      }
    });

    maintSections.forEach((sec) => {
      const logObj = { ...parseMaintenanceSection(sec, { fallbackYear }), boatId };
      parsedLogs.push({
        item: logObj,
        rawText: sec.trim(),
        docTarget: "maintenance",
        year: logObj.date ? logObj.date.slice(0, 4) : String(fallbackYear),
        isDuplicate: isDuplicateLog(logObj, existingLogs)
      });
    });

    return {
      voyages: parsedVoyages,
      logs: parsedLogs
    };
  }

  return {
    parseVoyageBlock,
    parseMaintenanceSection,
    parseRawTextBatch,
    classifyCategory
  };
})();
