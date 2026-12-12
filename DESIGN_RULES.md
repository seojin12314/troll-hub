# TROLL 사이트 디자인 규칙

방향: **"새벽 3시 PC방 벽의 그래피티 스티커판"**. 모임 대표 그림(assets/troll-cover.webp)의 세계를 그대로 잇는다.
진지한 건 인성뿐, 화면은 장난스럽게. 단 글 읽는 곳(공지·사건 기록)은 또렷하고 편해야 한다.

## 색 (css 변수, 이 밖의 색 금지)
- `--bg` #120a1f 바탕(짙은 보라 검정) · `--bg2` #1c1130 카드 바탕 · `--bg3` #2a1a47 눌린 면
- `--ink` #f6f0ff 본문 · `--mute` #a394c4 보조 글
- `--pink` #ff3ea5 주인공(네온 핑크, 버튼·강조) · `--yellow` #ffe23d ㅋㅋㅋ 포인트
- `--mint` #4dffc3 긍정·모집중 · `--red` #ff4d5e 위험·유죄 · `--line` #3b2a5e 테두리
- `--paper` #f4ead2 판결문 종이 · `--paper-ink` #2a1c12 종이 위 글씨
- 핑크가 주인공, 노랑은 한 화면에 한두 군데만. 보라 그라데이션 떡칠 금지.

## 글꼴 (Google Fonts)
- 로고·영문 큰 글: `Rubik Wet Paint` (흘러내리는 페인트, "TROLL"에만)
- 한글 제목: `Pretendard` 800 (Black Han Sans는 읽기 어렵다는 지적으로 12/13 교체)
- 본문: `Pretendard` (400/500/700). 밝은 색(핑크·노랑·민트·빨강) 바탕 위 글씨는 항상 짙은 색, 흰 글씨 금지
- 판결문·사건번호: `Gowun Batang`
- 본문 16px, 줄간격 1.65. 제목은 크고 과감하게(모바일 28px, 데스크톱 44px 이상).

## 모양
- 스티커: 굵은 검정 외곽선(2px #000) + 흰 테두리(3px) + 살짝 기울임(-2deg~2deg) + 딱딱한 그림자(4px 4px 0 #000). 큰 포인트 요소에만.
- 카드: `--bg2`, 테두리 1px `--line`, 모서리 14px. 마우스 올리면 핑크 테두리 + 2px 떠오름.
- 버튼: 알약 아님. 모서리 10px, 굵은 글씨, 주 버튼은 핑크 바탕 검정 글씨 + 딱딱한 그림자, 누르면 그림자 쪽으로 눌림.
- 배경: 은은한 벽돌/격자 무늬 + 위쪽에 핑크 네온 번짐 하나. 노이즈 과하지 않게.
- 재판소만 분위기가 바뀐다: 같은 어두운 바탕 위에 **크림색 종이(.paper)** 가 올라오고 붉은 도장(.stamp)이 찍힌다. 엄숙한 척하는 장난.
- 격자 표(엑셀 모양) 금지. 목록은 행(.row) 또는 카드로.
- 긴 목록은 처음 8개 + "더 보기".

## 움직임
- 첫 화면: 로고가 페인트 흘러내리듯 등장, 카드들은 60ms 간격으로 차례로 올라옴.
- 호버: 스티커가 살짝 반대로 기울어짐. 투표 완료 시 도장 쾅(scale 2→1 + 흔들림).
- `prefers-reduced-motion`이면 전부 끔.

## 말투
- 반말 섞인 가벼운 존댓말, 공지문 드립 톤 유지. 예: "아직 아무도 없어요. 첫 판 열어주실 분?"
- 빈 화면·오류 문구도 드립 한 줄 + 할 수 있는 행동 한 줄.
- 재판소는 과하게 격식체: "본 법정은…", "피고는…".

## 공통 부품 클래스 (css/base.css가 구현, 모든 화면이 이것만 사용)
레이아웃: `.page` `.page-head`(안에 `h1.title`, `p.sub`) `.grid2` `.grid3` `.stack`(세로 간격) `.spread`(양끝 정렬)
면: `.card` `.card.sticker` `.card.link`(누를 수 있는 카드) `.paper` `.empty`
목록: `.list` `.row`(안에 `.row-main`, `.row-side`) `.more`(더 보기 버튼)
글: `.title` `.h2` `.h3` `.meta`(보조 작은 글) `.kk`(노란 ㅋㅋㅋ 장식 글) `.serif`(판결문 글꼴)
칩: `.chip` + `.pink` `.yellow` `.mint` `.red` `.gray`
버튼: `.btn` + `.primary` `.ghost` `.danger` `.sm` `.block`
입력: `.field`(label + 입력 묶음) `.input` `.textarea` `.select` `.hint`
탭: `.tabs` `.tab` `.tab.on`
사람: `.avatar`(닉네임 첫 글자 스티커, `.avatar.sm`) `.seats` `.seat` `.seat.on`(파티 자리)
재판: `.stamp`(+ `.guilty` `.innocent` `.pending`) `.versus`(원고 vs 피고 대결판) `.record`(+ `.plaintiff` `.defendant` `.juror` 기록 말풍선) `.tally`(득표 막대, 안에 `.bar` > `i` 너비%)
기타: `.toast` `.modal-back` `.modal` `.badge-dot`
