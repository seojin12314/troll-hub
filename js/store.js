// 저장소 입구. config.js 를 보고 local(체험) 또는 supabase 구현을 골라 같은 모양으로 위임한다.
// 화면은 `import { store } from '../store.js'` 후 `await store.me()` 처럼 바로 쓰면 된다.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

// 공지 03의 ①~⑦ 이름 + '기타'
export const CHARGES = [
  '여미새·남미새 행위',
  '분란 조장 및 분노조절 실패',
  '고의적인 게임 방해',
  '과도한 훈수 및 실력 비하',
  '선을 넘는 장난',
  '친목질 및 파벌 형성',
  '기타 금지 행위',
  '기타',
];

export const SENTENCES = ['무죄', '경범죄', '일반 범죄', '중범죄', '최고형'];

export const SENTENCE_INFO = {
  '무죄': { punish: '혐의 없음', desc: '아무 일도 없었던 것으로 합니다. 무죄 추정의 원칙, 이것이 사법부입니다.' },
  '경범죄': { punish: '구두 경고', desc: '"다음엔 좀 조심하세요" 한마디 듣고 끝납니다. 전과 기록은 남습니다.' },
  '일반 범죄': { punish: '공식 경고', desc: '공식 경고장이 발부되고 전과 기록이 남습니다.' },
  '중범죄': { punish: '7일 활동 정지', desc: '7일 동안 글쓰기·모집 참여·투표가 막힙니다. 전과 기록이 남습니다.' },
  '최고형': { punish: '모임 영구 추방', desc: '모임에서 영구 추방됩니다. 전과 기록이 남습니다.' },
};

// 가입 때 고르는 티어 목록(현재·최대·증바람 체감 티어 모두 이 값 중에서)
export const TIERS = ['아이언', '브론즈', '실버', '골드', '플래티넘', '에메랄드', '다이아몬드', '마스터 이상', '언랭크'];

export const mode = SUPABASE_URL && SUPABASE_ANON_KEY ? 'supabase' : 'local';

let implPromise = null;
function impl() {
  if (!implPromise) {
    implPromise = import(mode === 'supabase' ? './store-supabase.js' : './store-local.js').then((m) => m.api);
  }
  return implPromise;
}

const METHODS = [
  'me', 'signUp', 'signIn', 'signOut', 'listMembers',
  'listParties', 'createParty', 'joinParty', 'leaveParty', 'closeParty', 'saveTeams',
  'listPosts', 'getPost', 'createPost', 'deletePost', 'toggleLike', 'addComment', 'listGames', 'uploadImage',
  'listCases', 'getCase', 'fileCase', 'addRecord', 'setCaseStatus', 'castVote', 'closeVote',
  'adminListMembers', 'adminUpdateMember', 'adminSetStatus', 'adminResetPassword', 'deleteParty', 'adminStats', 'listAdminLog',
];

export const store = { mode };
for (const name of METHODS) {
  store[name] = async (...args) => (await impl())[name](...args);
}

// onAuth 는 구독 해제 함수를 "바로" 돌려준다(구현 로드 전이어도 해제 가능).
store.onAuth = (cb) => {
  let off = null;
  let dead = false;
  impl().then((api) => { if (!dead) off = api.onAuth(cb); });
  return () => { dead = true; if (off) off(); };
};
