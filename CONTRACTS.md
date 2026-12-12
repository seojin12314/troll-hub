# TROLL 사이트 약속 문서 (모든 작업자가 이대로 맞춘다)

빌드 도구 없음. 순수 HTML + CSS + ES 모듈 JS. `index.html` 하나에 해시 라우팅.
모든 화면 글은 한국어. 디자인은 DESIGN_RULES.md, 클래스는 거기 적힌 공통 부품만 사용(화면 전용 CSS가 꼭 필요하면 `css/<화면>.css`에 최소한으로).

## 파일과 담당
| 파일 | 담당 |
|---|---|
| index.html, css/base.css, js/app.js(라우터·머리말·꼬리말), js/ui.js, js/pages/home.js, js/pages/rules.js, js/pages/login.js, js/pages/members.js | 틀 담당 |
| js/store.js, js/store-local.js, js/store-supabase.js, js/config.js, supabase/schema.sql, supabase/README.md | 저장소 담당 |
| js/pages/aram.js, js/pages/games.js, js/pages/post.js, css/play.css | 놀이터 담당 |
| js/pages/court.js, js/pages/case.js, js/pages/case-new.js, css/court.css | 재판소 담당 |

남의 파일은 고치지 않는다.

## 주소
`#/` 홈 · `#/rules` 공지·규칙 · `#/aram` 증바람 · `#/games` 종합게임 · `#/games/<게임이름>` 게임별
`#/post/<id>` 글 보기 · `#/court` 재판소 · `#/court/new` 사건 접수 · `#/court/<id>` 사건 · `#/members` 모임원 · `#/login` 로그인·가입

## 화면 모듈 규칙
각 `js/pages/*.js`는 `export async function render(root, params)` 하나를 내보낸다.
`root`는 비워진 `<main>` 요소, `params`는 주소의 뒷부분 배열(예: `#/games/배그` → `['배그']`).
app.js가 불러주는 대응: home, rules, login, members, aram, games, post, court, case-new(`#/court/new`), case(`#/court/<id>`).
css/play.css, css/court.css는 index.html에서 미리 link 한다(파일 없으면 빈 파일이라도 둘 것).
데이터가 바뀌면 그 화면이 스스로 `render`를 다시 불러 갱신한다.

## js/ui.js 가 내보내는 것
- `esc(str)` HTML 이스케이프. **사용자 글은 반드시 esc 후 삽입.**
- `toast(msg, kind='ok'|'err')`
- `openModal({title, body, actions:[{label, kind, onClick}]})` → `close()` 반환. body는 HTML 문자열 또는 요소.
- `timeAgo(iso)` "3분 전" · `fmtWhen(iso)` "오늘 21:30" / "12/14(월) 21:30"
- `nav(hash)` 주소 이동 · `needLogin()` 로그인 안 했으면 안내 후 `#/login`으로 보내고 false 반환
- `avatar(nick, small=false)` 아바타 HTML 문자열
- `chip(text, color)` 칩 HTML 문자열
- `linkify(text)` esc 후 줄바꿈→`<br>`, http 링크→`<a target=_blank rel=noopener>`

## js/store.js 가 내보내는 것 (`import { store } from '../store.js'`)
모두 Promise. 실패는 `Error(한국어 문구)`를 던진다. 화면은 catch해서 toast.
config.js의 `SUPABASE_URL`이 비어 있으면 local(브라우저 저장, 체험용 예시 데이터 포함), 있으면 supabase 구현을 쓴다.

### 회원
- `me()` → `null | {id, nick, role:'member'|'admin', tier, joinedAt, status:'active'|'suspended'|'banned', suspendedUntil}`
- `signUp({nick, password, tier, gender, agree})` · `signIn({nick, password})` · `signOut()`
- `onAuth(cb)` 로그인 상태 바뀔 때 호출
- `listMembers()` → `[{id,nick,role,tier,joinedAt,status,suspendedUntil, records:[{caseId,caseNo,sentence,date}]}]`
- 정지·추방 회원은 글쓰기·참여·투표 시 오류.

### 모집 (같이 할 사람)
모집 = `{id, kind:'aram'|'game', game, title, note, startsAt, slots, host:{id,nick}, members:[{id,nick}], closed, createdAt}` (host도 members에 포함)
- `listParties({kind, game})` 최신순, 닫힌 것은 뒤로 · `createParty({kind, game, title, note, startsAt, slots})`
- `joinParty(id)` · `leaveParty(id)` · `closeParty(id)`(방장·운영진)

### 글
글 = `{id, board:'aram'|'game', game, title, body, image, author:{id,nick}, createdAt, likes, likedByMe, commentCount}`
- `listPosts({board, game})` · `getPost(id)` → 글 + `comments:[{id, body, author, createdAt}]`
- `createPost({board, game, title, body, image})` · `deletePost(id)`(글쓴이·운영진) · `toggleLike(id)` · `addComment(postId, body)`
- `listGames()` → `[{name, posts, parties}]` 종합게임 쪽에 한 번이라도 쓰인 게임 이름 목록(기본: 배틀그라운드, 좀보이드)
- `uploadImage(file)` → 주소 문자열(local은 줄인 dataURL)

### 재판
사건 = `{id, no('2026트롤7' 형식), title, charge, body, plaintiff:{id,nick}, defendant:{id,nick}, status, createdAt, voteEndsAt, records, voteCount, myVote, verdict}`
- `status`: `'접수'` → `'변론'` → `'투표'` → `'선고'` (또는 `'기각'`)
- `CHARGES` (store.js에서 같이 내보냄): 공지 03의 ①~⑦ 이름 배열 + '기타'
- `SENTENCES`: `['무죄','경범죄','일반 범죄','중범죄','최고형']`, `SENTENCE_INFO[이름]` = `{punish:'구두 경고' 등, desc}`
- `records`: `[{id, type:'statement'|'evidence'|'question'|'answer', side:'plaintiff'|'defendant'|'juror', author:{id,nick}, body, link, image, createdAt}]`
- `verdict`(선고 후에만): `{guilty:'plaintiff'|'defendant'|'none', sentence, valid, tallyGuilty:{plaintiff,defendant,none}, tallySentence:{...}, reason}`
- `listCases()` · `getCase(id)`
- `fileCase({title, charge, defendantId, body})` → 원고는 나. 상태 '접수'.
- `addRecord(caseId, {type, body, link, image})` 당사자는 statement·evidence·answer, 그 외 모임원은 question만. '선고'·'기각' 뒤엔 불가.
- `setCaseStatus(caseId, status)` 진행은 **당사자가 아닌 운영진**. '투표'로 넘기면 voteEndsAt = 48시간 뒤.
- `castVote(caseId, {guilty, sentence})` 당사자는 불가, 1인 1표(다시 누르면 바꿈), 익명. guilty가 'none'이면 sentence는 '무죄'.
- `closeVote(caseId)` 당사자 아닌 운영진, 또는 voteEndsAt 지나면 누가 열어봐도 자동 마감.
- 판결 규칙: 유효표 3표 미만 → 징계 미확정(guilty 'none', reason에 이유). 한쪽이 유효표 **과반**을 얻어야 유죄. 형량은 유죄 쪽에 던진 표 중 최다 형량(동률이면 가벼운 쪽). 과반 없으면 징계 미확정.
- 처벌 반영: 경범죄·일반 범죄 → 전과 기록만, 중범죄 → 7일 활동 정지, 최고형 → 영구 추방.
- 개별 표는 누구에게도 보이지 않는다. 투표 중엔 `voteCount`(총 표 수)와 `myVote`만.

## 공지 원문
js/pages/rules.js에 모임 공지 전문을 그대로 싣는다(원문은 NOTICE.md).

## 2차 변경 (12/13) — 이 절이 위 내용보다 우선
- **티어 3종**: 회원에 `tier`(현재 티어), `peakTier`(최대 티어), `feelTier`(증바람 체감 티어) 저장. `signUp({nick,password,gender,tier,peakTier,feelTier,agree})` 셋 다 필수, 값은 `TIERS`. 가입 조건(남성 골드 이상)은 **현재 티어** 기준 그대로. `me()`·`listMembers()`에 셋 다 포함. 예전 데이터에 없으면 `tier` 값으로 채움.
- **모집 참석자**: `party.members`와 `party.host`는 `{id, nick, tier, feelTier}`.
- **증바람 내전**: 증바람 모집에 `mode:'일반'|'내전'`. 일반은 정원 2~5(기본 5), 내전은 2~10(기본 10). `createParty({..., mode})`. 종합게임은 mode 없음(정원 2~20 그대로).
- **팀 결과**: `party.teams` = `null | {a:[이름…], b:[이름…], by:닉네임, at:iso, method:'random'|'balance'}`. `store.saveTeams(partyId, {a, b, method})` — 방장·운영진만, 이름은 문자열 배열(사이트 회원이 아닌 손님 이름도 허용, 각 1~10자, 합쳐 2~10명, 중복 불가). 다시 저장하면 덮어씀. 갱신된 모집을 돌려줌.
- **증바람 썰·자랑 삭제**: 증바람 화면에서 글 탭 제거. `board:'aram'` 글은 어디에도 노출하지 않음(홈 최근 글도 종합게임 글만). 저장소의 글 기능 자체는 종합게임용으로 유지, 예시 데이터의 증바람 글은 제거.

## 3차 변경 (12/13) — 운영진 관리 화면
- 주소 `#/admin` → `js/pages/admin.js`(+ `css/admin.css`). 머리말·모바일 탭에 "관리" 메뉴는 `me.role==='admin'`일 때만. 운영진이 아니면 화면 대신 안내.
- 저장소 추가 함수(전부 운영진만, 정지·추방된 운영진은 불가, 아니면 `Error('운영진만 할 수 있어요.')`):
  - `adminListMembers()` → listMembers 항목 + `gender`
  - `adminUpdateMember(id, {role, tier, peakTier, feelTier})` 준 것만 변경. 마지막 남은 운영진은 일반 회원으로 못 내림.
  - `adminSetStatus(id, {status:'active'|'suspended'|'banned', days, reason})` 정지는 days(1~365) 필수, 정지·추방은 reason(2자 이상) 필수. 자기 자신은 불가.
  - `adminResetPassword(id, newPassword)` 6자 이상. (supabase 구현은 클라이언트에서 불가 → `Error('비밀번호 초기화는 Supabase 대시보드에서 해 주세요.')`)
  - `deleteParty(id)` 방장·운영진. `deletePost(id)`는 기존 것 사용.
  - `adminStats()` → `{members, active, suspended, banned, admins, openParties, openCases, votingCases, posts}`
  - `listAdminLog()` → 누구나 읽기 가능, 최신순 `[{id, at, by:닉네임, action, target:닉네임|제목, detail}]`. 위 변경 함수와 운영진의 글·모집 삭제, 사건 상태 변경(setCaseStatus·closeVote를 운영진이 눌렀을 때)이 전부 자동 기록된다. action은 한국어 짧은 말('활동 정지 7일', '추방', '정지 해제', '운영진 지정', '운영진 해제', '티어 수정', '비밀번호 초기화', '모집 삭제', '글 삭제', '사건 상태 변경' 등), detail은 사유.
- 원칙: 징계의 기본은 재판이다. 운영진 직접 조치는 광고 계정·긴급 상황용이며 모두에게 공개되는 운영 기록에 남는다(모임원 화면에서도 볼 수 있게).

## 4차 변경 (12/13) — 배심원 질의 익명
- 법정 기록 중 `type:'question'`(배심원 질문)은 익명이다. 저장은 실제 글쓴이로 하되 내려줄 때:
  - 일반 모임원·비로그인: `author:{id:null, nick:'익명 배심원 N'}`, `anon:true`. N은 그 사건에서 질문을 처음 올린 순서대로 사람마다 1,2,3…(같은 사람은 같은 번호).
  - 본인: 위와 같되 `mine:true` 추가.
  - 활동 중인 운영진: 위와 같되 `realAuthor:{id,nick}` 추가(운영진만 실명 확인). 단 **그 사건의 당사자인 운영진에게는 주지 않는다.**
- 당사자의 statement·evidence·answer는 지금처럼 실명.
- 투표는 지금처럼 완전 익명(운영진도 개별 표를 볼 수 없음). 변경 없음.
- listCases·getCase 둘 다 적용. 홈·재판소 목록 어디에도 질문자 실명이 새면 안 된다.
