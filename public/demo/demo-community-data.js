/**
 * demo/community 용 인메모리 데이터 레이어.
 * public/community/community-data.js 의 화면 계약을 그대로 흉내내되,
 * Firestore/Supabase 없이 브라우저 메모리에서만 동작한다.
 */
import { DEMO_USER } from './demo-seed.js';

const nowTs = () => ({ seconds: Math.floor(Date.now() / 1000), toMillis() { return this.seconds * 1000; } });
const clone = (x) => JSON.parse(JSON.stringify(x));
const rid = (p = 'id') => `${p}-${Math.random().toString(36).slice(2, 10)}`;
const delay = (v) => Promise.resolve(v);
const normMs = (ts) => ts?.toMillis ? ts.toMillis() : ts?.seconds ? ts.seconds * 1000 : +new Date(ts || Date.now());

const BOARD_LIST = [
  { id:'free', name:'자유게시판', order:1, anonOnly:false, allowImages:true, allowRating:false, access:'all', allowedTeams:[], allowedUsers:[], builtin:true },
  { id:'secret', name:'비밀게시판', order:2, anonOnly:true, allowImages:true, allowRating:false, access:'all', allowedTeams:[], allowedUsers:[], builtin:true },
  { id:'info', name:'정보게시판', order:3, anonOnly:false, allowImages:true, allowRating:false, access:'all', allowedTeams:[], allowedUsers:[], builtin:true },
  { id:'review', name:'강의·활동 리뷰', order:4, anonOnly:false, allowImages:true, allowRating:true, access:'all', allowedTeams:[], allowedUsers:[], builtin:true },
  { id:'meetup', name:'번개', order:5, anonOnly:false, allowImages:true, allowRating:false, access:'all', allowedTeams:[], allowedUsers:[], builtin:true },
  { id:'flex', name:'시간표 자랑', order:6, anonOnly:false, allowImages:true, allowRating:false, access:'all', allowedTeams:[], allowedUsers:[], builtin:true },
];
const BOARDS = Object.fromEntries(BOARD_LIST.map(b => [b.id, b]));
export { BOARDS };
export const BLIND_THRESHOLD = 5;
export const CHAT_EDIT_WINDOW_MS = 30_000;

const me = {
  uid: DEMO_USER.id,
  id: DEMO_USER.id,
  username: DEMO_USER.username,
  nickname: '체험계정',
  realName: '체험계정',
  hasCustomNick: false,
  photoUrl: '',
  allowedTeams: DEMO_USER.allowed_teams || [],
  role: 'superadmin',
  isAdmin: true,
  isSuperAdmin: true,
};

const state = {
  boards: clone(BOARD_LIST),
  posts: [],
  postImages: new Map(),
  comments: new Map(),
  likes: new Map(),
  scraps: new Map(),
  reports: new Map(),
  audit: [],
  notifications: [],
  meetups: [],
  chats: { queue: [], rooms: [] },
  profile: { communityNickname: '', communityPhotoUrl: '' },
};

const subs = {
  feed: new Set(),
  comments: new Map(),
  notifications: new Set(),
  meetups: new Set(),
  online: new Set(),
  chatMsgs: new Map(),
  chatRooms: new Map(),
  waiters: new Set(),
};

function boardOf(id) { return state.boards.find(b => b.id === id) || null; }
export function getBoard(id) { return boardOf(id); }
export function boardName(id) { return boardOf(id)?.name || id; }
export function isAnonOnly(id) { return !!boardOf(id)?.anonOnly; }
export function boardFeature(id, key) { return !!boardOf(id)?.[key]; }
export function boardExists(id) { return !!boardOf(id); }
export function canAccessBoard(board, user) {
  if (!board) return false;
  if (board.access !== 'restricted') return true;
  if (!user) return false;
  if (user.isAdmin) return true;
  return (board.allowedTeams || []).some(t => (user.allowedTeams || []).includes(t)) || (board.allowedUsers || []).includes(user.uid);
}

function emitFeed() {
  for (const s of subs.feed) {
    const rows = state.posts.filter(p => p.board === s.board && p.status === 'ACTIVE').sort((a,b) => normMs(b.createdAt)-normMs(a.createdAt)).slice(0, s.max);
    s.cb(clone(rows));
  }
}
function emitComments(postId) {
  const set = subs.comments.get(postId); if (!set) return;
  const rows = (state.comments.get(postId) || []).filter(c => c.status === 'ACTIVE').sort((a,b) => normMs(a.createdAt)-normMs(b.createdAt));
  set.forEach(cb => cb(clone(rows)));
}
function emitNotifications() {
  const rows = state.notifications.filter(n => n.toUid === me.uid).sort((a,b) => normMs(b.createdAt)-normMs(a.createdAt));
  subs.notifications.forEach(cb => cb(clone(rows)));
}
function emitMeetups() {
  const rows = state.meetups.slice().sort((a,b) => normMs(b.createdAt)-normMs(a.createdAt));
  subs.meetups.forEach(s => s.cb(clone(rows.slice(0, s.max))));
}
function emitOnline() { subs.online.forEach(cb => cb(7)); }
function emitChat(roomId) {
  const msgs = (state.chats.rooms.find(r => r.id === roomId)?.messages || []).slice();
  (subs.chatMsgs.get(roomId) || new Set()).forEach(cb => cb(clone(msgs)));
  const room = state.chats.rooms.find(r => r.id === roomId) || null;
  (subs.chatRooms.get(roomId) || new Set()).forEach(cb => cb(clone(room)));
}

function pushAudit(action, target, after = {}) {
  state.audit.unshift({ id: rid('audit'), action, target, after, username: me.username, displayName: me.nickname, timestamp: nowTs() });
}
function pushNotification(toUid, { type='info', text='', link='' } = {}) {
  state.notifications.unshift({ id: rid('noti'), toUid, type, text, link, read:false, createdAt: nowTs() });
  emitNotifications();
}
export { pushNotification };

function seed() {
  const img1 = 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="100%" height="100%" fill="#dbeafe"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-size="72" fill="#1d4ed8">유스나루 체험 이미지 1</text></svg>`);
  const img2 = 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="100%" height="100%" fill="#ede9fe"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-size="72" fill="#6d28d9">유스나루 체험 이미지 2</text></svg>`);
  const img3 = 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="100%" height="100%" fill="#dcfce7"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-size="72" fill="#15803d">유스나루 체험 이미지 3</text></svg>`);
  const posts = [
    { board:'free', title:'체험판 자유게시판입니다', content:'사진 전체보기, 댓글, 공감, 스크랩까지 모두 체험할 수 있어요.\n링크도 동작합니다: youthnaroo.xyz', isAnonymous:false, authorNickname:'체험계정', likeCount:2, scrapCount:1, commentCount:2, viewCount:15, imageCount:2, rating:0 },
    { board:'secret', title:'익명 게시판 예시', content:'익명 번호가 어떻게 보이는지 확인해보세요.', isAnonymous:true, authorNickname:null, likeCount:4, scrapCount:0, commentCount:1, viewCount:9, imageCount:0, rating:0 },
    { board:'info', title:'체험판 안내', content:'이 데모의 데이터는 실제 서비스에 저장되지 않습니다.', isAnonymous:false, authorNickname:'운영팀', likeCount:3, scrapCount:2, commentCount:0, viewCount:21, imageCount:1, rating:0 },
    { board:'review', title:'공간 만족도 후기', content:'창의나루 사용감이 좋아요.', isAnonymous:false, authorNickname:'리뷰어', likeCount:5, scrapCount:1, commentCount:0, viewCount:12, imageCount:0, rating:5 },
    { board:'flex', title:'우리 시간표 자랑', content:'이번 시즌 배치가 잘 나왔어요!', isAnonymous:false, authorNickname:'시간표덕후', likeCount:7, scrapCount:3, commentCount:0, viewCount:18, imageCount:3, rating:0 },
  ];
  posts.forEach((p, i) => {
    const id = `post-${i+1}`;
    const row = { id, status:'ACTIVE', reportCount: i===1 ? 2 : 0, anonSeq:1, createdAt: { seconds: Math.floor(Date.now()/1000) - (i+1)*1800, toMillis(){return this.seconds*1000;} }, ...p };
    state.posts.push(row);
    if (p.imageCount) {
      const imgs = i===0 ? [img1, img2] : i===2 ? [img3] : [img1,img2,img3].slice(0,p.imageCount);
      state.postImages.set(id, imgs);
    }
  });
  state.comments.set('post-1', [
    { id:'c1', content:'사진 잘 보여요!', isAnonymous:false, isOp:false, anonNum:null, parentCommentId:null, authorUid:me.uid, authorNickname:'체험계정', likeCount:0, status:'ACTIVE', createdAt: nowTs() },
    { id:'c2', content:'익명 댓글도 가능해요.', isAnonymous:true, isOp:false, anonNum:1, parentCommentId:null, authorUid:null, authorNickname:null, likeCount:1, status:'ACTIVE', createdAt: nowTs() },
  ]);
  state.comments.set('post-2', [
    { id:'c3', content:'비밀글 예시 댓글', isAnonymous:true, isOp:false, anonNum:1, parentCommentId:null, authorUid:null, authorNickname:null, likeCount:0, status:'ACTIVE', createdAt: nowTs() },
  ]);
  state.reports.set('post-2', [
    { id:'r1', uid:'demo-a', reason:'테스트 신고 사유 1', createdAt: nowTs() },
    { id:'r2', uid:'demo-b', reason:'테스트 신고 사유 2', createdAt: nowTs() },
  ]);
  state.likes.set('post-1', new Set(['demo-a','demo-b']));
  state.scraps.set(me.uid, new Set(['post-1','post-3']));
  state.notifications = [
    { id:'n1', toUid:me.uid, type:'comment', text:'내 글 "체험판 자유게시판입니다"에 새 댓글이 달렸어요', link:'post-detail.html?id=post-1', read:false, createdAt: nowTs() },
    { id:'n2', toUid:me.uid, type:'like', text:'내 글 "체험판 자유게시판입니다"에 공감이 늘었어요', link:'post-detail.html?id=post-1', read:true, createdAt: nowTs() },
  ];
  state.meetups = [
    { id:'meet-1', title:'점심 먹을 사람', time:'오늘 12:30', location:'로비', description:'가볍게 식사해요', endAt: Date.now() + 3600_000, capacity:4, isAnonymous:false, hostUid:me.uid, hostNickname:'체험계정', participants:[me.uid,'demo-a'], participantCount:2, status:'OPEN', createdAt: nowTs() },
    { id:'meet-2', title:'스터디 메이트 구해요', time:'오늘 16:00', location:'창의나루', description:'숙제 같이 할 분!', endAt: Date.now() + 7200_000, capacity:5, isAnonymous:true, hostUid:'demo-b', hostNickname:null, participants:['demo-b'], participantCount:1, status:'OPEN', createdAt: nowTs() },
  ];
  state.chats.rooms = [
    { id:'room-1', participants:[me.uid,'demo-a'], status:'active', createdAt: nowTs(), reads:{[me.uid]:nowTs(), 'demo-a':nowTs()}, messages:[
      { id:'m1', senderUid:'demo-a', text:'안녕하세요! 체험 채팅입니다.', deleted:false, createdAt: nowTs() },
      { id:'m2', senderUid:me.uid, text:'반가워요 🙂', deleted:false, createdAt: nowTs() },
    ]},
  ];
}
seed();

export async function loadBoards() { return clone(state.boards.sort((a,b)=>(a.order??999)-(b.order??999))); }
export async function ensureBoardsLoaded() { return true; }
export async function ensureBoardsSeeded() { return true; }
export async function createBoard({ name, anonOnly=false, allowImages=true, allowRating=false, access='all', allowedTeams=[] } = {}) {
  const id = String(name || '').trim().toLowerCase().replace(/[^a-z0-9가-힣]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40) || rid('board');
  if (state.boards.find(b => b.id === id)) throw new Error('이미 같은 이름의 게시판이 있어요.');
  state.boards.push({ id, name: name.trim(), order: state.boards.length + 1, anonOnly, allowImages, allowRating, access, allowedTeams, allowedUsers:[], builtin:false });
  return id;
}
export async function updateBoard(id, patch = {}) { const b = boardOf(id); if (!b) throw new Error('게시판을 찾을 수 없어요.'); Object.assign(b, patch); }
export async function getBoardPostCount(board) { return state.posts.filter(p => p.board === board && p.status === 'ACTIVE').length; }
export async function deleteBoard(id) { state.boards = state.boards.filter(b => b.id !== id); }

export function getCurrentUser() { return delay(me); }
export async function logout() { return true; }
export async function requireLoginOrRedirect() { return me; }
export async function compressToDataUrl(file) { return new Promise((resolve) => {
  const fr = new FileReader(); fr.onload = () => resolve(fr.result); fr.onerror = () => resolve(null); fr.readAsDataURL(file);
}); }
export async function processImages(files) { const arr = []; for (const f of Array.from(files || []).slice(0,10)) { const x = await compressToDataUrl(f); if (x) arr.push(x); } return arr; }

export async function createPost({ board, title, content, isAnonymous=true, imageFiles=[], rating=0 }) {
  const b = boardOf(board); if (!b) throw new Error('알 수 없는 게시판입니다.');
  const id = rid('post');
  const images = b.allowImages ? await processImages(imageFiles) : [];
  const row = { id, board, title:(title||'').trim(), content:(content||'').trim(), isAnonymous: b.anonOnly ? true : !!isAnonymous, authorUid: b.anonOnly || isAnonymous ? null : me.uid, authorNickname: b.anonOnly || isAnonymous ? null : (state.profile.communityNickname || me.nickname), status:'ACTIVE', reportCount:0, likeCount:0, scrapCount:0, commentCount:0, viewCount:0, anonSeq:1, imageCount:images.length, createdAt: nowTs() };
  if (b.allowRating && rating) row.rating = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  state.posts.unshift(row);
  if (images.length) state.postImages.set(id, images);
  emitFeed();
  return id;
}
export function getPostImages(postId) { return delay(clone(state.postImages.get(postId) || [])); }
export function subscribeFeed(board, cb, { max = 30 } = {}) { const x = { board, cb, max }; subs.feed.add(x); emitFeed(); return () => subs.feed.delete(x); }
export async function fetchFeedPage(board, _afterCreatedAt = null, max = 20) { return clone(state.posts.filter(p => p.board === board && p.status === 'ACTIVE').sort((a,b)=>normMs(b.createdAt)-normMs(a.createdAt)).slice(0,max)); }
export async function getPost(postId, { countView = true } = {}) { const p = state.posts.find(x => x.id === postId); if (!p) return null; if (countView) p.viewCount = (p.viewCount || 0) + 1; return clone(p); }
export async function updatePost(postId, { title, content }) { const p = state.posts.find(x => x.id === postId); if (!p) throw new Error('게시글을 찾을 수 없습니다.'); if (title != null) p.title = title.trim().slice(0,60); if (content != null) p.content = content.trim().slice(0,1000); emitFeed(); }
export async function deletePost(postId) { state.posts = state.posts.filter(p => p.id !== postId); state.postImages.delete(postId); state.comments.delete(postId); emitFeed(); }

export async function toggleLike(postId) {
  const set = state.likes.get(postId) || new Set();
  const liked = set.has(me.uid);
  if (liked) set.delete(me.uid); else set.add(me.uid);
  state.likes.set(postId, set);
  const p = state.posts.find(x => x.id === postId); if (p) p.likeCount = set.size;
  emitFeed();
  return !liked;
}
export async function hasLiked(postId) { return (state.likes.get(postId) || new Set()).has(me.uid); }
export async function toggleScrap(postId) {
  const set = state.scraps.get(me.uid) || new Set();
  const has = set.has(postId);
  if (has) set.delete(postId); else set.add(postId);
  state.scraps.set(me.uid, set);
  const p = state.posts.find(x => x.id === postId); if (p) p.scrapCount = [...state.scraps.values()].filter(s => s.has(postId)).length;
  return !has;
}
export async function addComment(postId, { content, isAnonymous = true, parentCommentId = null }) {
  const arr = state.comments.get(postId) || [];
  const anonNums = arr.filter(c => c.isAnonymous).map(c => c.anonNum || 0);
  const anonNum = isAnonymous ? ((anonNums.length ? Math.max(...anonNums) : 0) + 1) : null;
  arr.push({ id: rid('c'), content:(content||'').trim(), isAnonymous: !!isAnonymous, isOp:false, anonNum, parentCommentId: parentCommentId || null, authorUid: isAnonymous ? null : me.uid, authorNickname: isAnonymous ? null : (state.profile.communityNickname || me.nickname), likeCount:0, status:'ACTIVE', createdAt: nowTs() });
  state.comments.set(postId, arr);
  const p = state.posts.find(x => x.id === postId); if (p) p.commentCount = arr.filter(c => c.status === 'ACTIVE').length;
  emitComments(postId); emitFeed();
  return arr[arr.length - 1].id;
}
export function subscribeComments(postId, cb) { if (!subs.comments.has(postId)) subs.comments.set(postId, new Set()); subs.comments.get(postId).add(cb); emitComments(postId); return () => subs.comments.get(postId)?.delete(cb); }
export async function toggleCommentLike(postId, commentId) { const arr = state.comments.get(postId) || []; const c = arr.find(x => x.id === commentId); if (c) c.likeCount = (c.likeCount || 0) + 1; emitComments(postId); }
export function authorLabel(item) { if (item.isOp) return '작성자'; if (item.isAnonymous) return item.anonNum != null ? `익명 ${item.anonNum}` : '익명'; return item.authorNickname || '익명'; }
export async function reportPost(postId, reason = '') { const arr = state.reports.get(postId) || []; if (arr.find(r => r.uid === me.uid)) return { duplicate: true }; arr.push({ id: rid('rep'), uid: me.uid, reason, createdAt: nowTs() }); state.reports.set(postId, arr); const p = state.posts.find(x => x.id === postId); if (p) { p.reportCount = arr.length; if (p.reportCount >= BLIND_THRESHOLD) p.status = 'BLINDED'; } pushAudit('커뮤니티_신고', postId, { reason }); emitFeed(); return { count: arr.length, blinded: p?.status === 'BLINDED' }; }
export async function adminSetPostStatus(postId, status) { const p = state.posts.find(x => x.id === postId); if (!p) throw new Error('게시글을 찾을 수 없습니다.'); p.status = status; pushAudit(status === 'BLINDED' ? '커뮤니티_블라인드' : '커뮤니티_블라인드해제', postId); emitFeed(); }
export async function adminDeletePost(postId) { state.posts = state.posts.filter(p => p.id !== postId); pushAudit('커뮤니티_삭제', postId); emitFeed(); }
export async function getReportedPosts({ max = 80 } = {}) { return clone(state.posts.filter(p => (p.reportCount || 0) > 0).sort((a,b)=>(b.reportCount||0)-(a.reportCount||0) || normMs(b.createdAt)-normMs(a.createdAt)).slice(0,max)); }
export async function getRecentPosts({ max = 80 } = {}) { return clone(state.posts.slice().sort((a,b)=>normMs(b.createdAt)-normMs(a.createdAt)).slice(0,max)); }
export async function getPostReports(postId) { return clone(state.reports.get(postId) || []); }
export async function getCommunityAuditLogs({ max = 100 } = {}) { return clone(state.audit.slice(0,max)); }
export async function deanonymizePost(postId, reason) { const p = state.posts.find(x => x.id === postId); if (!p) throw new Error('게시글을 찾을 수 없습니다.'); pushAudit('커뮤니티_작성자조회', postId, { reason, authorUid: p.authorUid || me.uid }); return { uid: p.authorUid || me.uid, username: me.username, nickname: p.authorNickname || me.nickname }; }
export async function addReview(args) { return createPost({ ...args, board:'review' }); }
export function subscribeReviews(cb, { max = 30 } = {}) { return subscribeFeed('review', cb, { max }); }

export async function createMeetup({ title, time, location, description, endAt, capacity, isAnonymous }) {
  state.meetups.unshift({ id: rid('meet'), title, time, location, description, endAt, capacity, isAnonymous: !!isAnonymous, hostUid: me.uid, hostNickname: isAnonymous ? null : (state.profile.communityNickname || me.nickname), participants:[me.uid], participantCount:1, status:'OPEN', createdAt: nowTs() });
  emitMeetups();
}
export function subscribeMeetups(cb, { max = 50 } = {}) { const s = { cb, max }; subs.meetups.add(s); emitMeetups(); return () => subs.meetups.delete(s); }
export async function toggleMeetupJoin(id) { const m = state.meetups.find(x => x.id === id); if (!m) throw new Error('번개를 찾을 수 없어요.'); const has = m.participants.includes(me.uid); if (has) m.participants = m.participants.filter(x => x !== me.uid); else if (m.participants.length < (m.capacity || 999)) m.participants.push(me.uid); else throw new Error('정원이 찼어요.'); m.participantCount = m.participants.length; emitMeetups(); return !has; }
export async function deleteMeetup(id) { state.meetups = state.meetups.filter(x => x.id !== id); emitMeetups(); }
export async function getUserNickname(uid) { if (uid === me.uid) return state.profile.communityNickname || me.nickname; return ({'demo-a':'체험참가자','demo-b':'익명참가자'})[uid] || '익명'; }

export async function startMatch() {
  const waiting = state.chats.queue.find(uid => uid !== me.uid);
  if (waiting) {
    state.chats.queue = state.chats.queue.filter(uid => uid !== waiting);
    const roomId = rid('room');
    const room = { id: roomId, participants:[me.uid, waiting], status:'active', createdAt: nowTs(), reads:{[me.uid]:nowTs(), [waiting]:nowTs()}, messages:[] };
    state.chats.rooms.unshift(room);
    emitChat(roomId);
    return { roomId };
  }
  if (!state.chats.queue.includes(me.uid)) state.chats.queue.push(me.uid);
  return { waiting: true };
}
export async function waitForMatch(cb) {
  const waiter = { cb };
  subs.waiters.add(waiter);
  setTimeout(() => {
    if (!subs.waiters.has(waiter)) return;
    state.chats.queue = state.chats.queue.filter(uid => uid !== me.uid);
    const roomId = rid('room');
    const peer = 'demo-a';
    const room = { id: roomId, participants:[me.uid, peer], status:'active', createdAt: nowTs(), reads:{[me.uid]:nowTs(), [peer]:nowTs()}, messages:[{ id:rid('m'), senderUid:peer, text:'안녕하세요! 체험 채팅방이에요.', deleted:false, createdAt: nowTs() }] };
    state.chats.rooms.unshift(room);
    subs.waiters.delete(waiter);
    cb(roomId);
    emitChat(roomId);
  }, 600);
  return () => subs.waiters.delete(waiter);
}
export async function cancelMatch() { state.chats.queue = state.chats.queue.filter(uid => uid !== me.uid); return true; }
export function subscribeChat(roomId, cb) { if (!subs.chatMsgs.has(roomId)) subs.chatMsgs.set(roomId, new Set()); subs.chatMsgs.get(roomId).add(cb); emitChat(roomId); return () => subs.chatMsgs.get(roomId)?.delete(cb); }
export function subscribeChatRoom(roomId, cb) { if (!subs.chatRooms.has(roomId)) subs.chatRooms.set(roomId, new Set()); subs.chatRooms.get(roomId).add(cb); emitChat(roomId); return () => subs.chatRooms.get(roomId)?.delete(cb); }
export async function sendChatMessage(roomId, text) { const room = state.chats.rooms.find(r => r.id === roomId); if (!room) throw new Error('대화방을 찾지 못했어요.'); room.messages.push({ id: rid('m'), senderUid: me.uid, text, deleted:false, createdAt: nowTs() }); room.reads[me.uid] = nowTs(); emitChat(roomId); setTimeout(() => { if (room.status !== 'active') return; room.messages.push({ id: rid('m'), senderUid: room.participants.find(x => x !== me.uid), text:'체험용 자동 응답입니다 🙂', deleted:false, createdAt: nowTs() }); room.reads[room.participants.find(x => x !== me.uid)] = nowTs(); emitChat(roomId); }, 400); }
export async function leaveChat(roomId) { const room = state.chats.rooms.find(r => r.id === roomId); if (room) room.status = 'ended'; emitChat(roomId); }
export async function editChatMessage(roomId, id, next) { const room = state.chats.rooms.find(r => r.id === roomId); const m = room?.messages.find(x => x.id === id && x.senderUid === me.uid); if (!m) throw new Error('수정할 수 없어요.'); if (Date.now() - normMs(m.createdAt) > CHAT_EDIT_WINDOW_MS) throw new Error('수정 시간이 지났어요.'); m.text = next.trim(); m.editedAt = nowTs(); emitChat(roomId); }
export async function deleteChatMessage(roomId, id) { const room = state.chats.rooms.find(r => r.id === roomId); const m = room?.messages.find(x => x.id === id && x.senderUid === me.uid); if (!m) throw new Error('삭제할 수 없어요.'); m.deleted = true; m.text = ''; emitChat(roomId); }
export async function markChatRead(roomId) { const room = state.chats.rooms.find(r => r.id === roomId); if (room) room.reads[me.uid] = nowTs(); emitChat(roomId); }

export async function startPresence() { emitOnline(); return true; }
export function subscribeOnlineCount(cb) { subs.online.add(cb); emitOnline(); return () => subs.online.delete(cb); }
export async function getChatRoomsForAdmin({ max = 100 } = {}) { return clone(state.chats.rooms.slice(0,max)); }
export async function getChatMessagesForAdmin(roomId) { return clone(state.chats.rooms.find(r => r.id === roomId)?.messages || []); }
export function subscribeNotifications(cb, { max = 30 } = {}) {
  const fn = (rows) => cb(rows.slice(0, max));
  subs.notifications.add(fn);
  emitNotifications();
  // 운영 구현은 Promise<unsubscribe> 형태로도 소비된다(home.html 의 .catch 등).
  return Promise.resolve(() => subs.notifications.delete(fn));
}
export async function markAllNotificationsRead() { state.notifications.forEach(n => { if (n.toUid === me.uid) n.read = true; }); emitNotifications(); }
export async function syncMyNotifications() { emitNotifications(); }

async function fetchByType(type, max = 50) {
  if (type === 'posts') return state.posts.filter(p => p.authorUid === me.uid || (!p.isAnonymous && p.authorNickname === (state.profile.communityNickname || me.nickname))).slice(0,max);
  if (type === 'scraps') { const set = state.scraps.get(me.uid) || new Set(); return state.posts.filter(p => set.has(p.id)).slice(0,max); }
  if (type === 'comments') {
    const ids = new Set();
    for (const [pid, arr] of state.comments.entries()) if (arr.some(c => c.authorUid === me.uid || c.authorNickname === (state.profile.communityNickname || me.nickname))) ids.add(pid);
    return state.posts.filter(p => ids.has(p.id)).slice(0,max);
  }
  return [];
}
export async function getMyPosts({ max = 50 } = {}) { return clone(await fetchByType('posts', max)); }
export async function getMyScraps({ max = 50 } = {}) { return clone(await fetchByType('scraps', max)); }
export async function getMyComments({ max = 50 } = {}) { return clone(await fetchByType('comments', max)); }
export async function getProfileStats() { const posts = await fetchByType('posts', 500); return { postCount: posts.length, likeCount: posts.reduce((s,p)=>s+(p.likeCount||0),0), commentCount: posts.reduce((s,p)=>s+(p.commentCount||0),0) }; }
export async function updateMyNickname(nickname) { state.profile.communityNickname = (nickname || '').trim().slice(0,20); me.nickname = state.profile.communityNickname || '체험계정'; return me.nickname; }
export async function updateMyProfile({ nickname, photoDataUrl } = {}) { if (nickname !== undefined) { state.profile.communityNickname = (nickname || '').trim().slice(0,20); me.nickname = state.profile.communityNickname || '체험계정'; me.hasCustomNick = !!state.profile.communityNickname; } if (photoDataUrl !== undefined) { state.profile.communityPhotoUrl = photoDataUrl || ''; me.photoUrl = state.profile.communityPhotoUrl; } return { nickname: me.nickname, hasCustomNick: me.hasCustomNick, photoUrl: me.photoUrl }; }
export async function getTeams() { return [
  { id:'narujigi', name:'나루지기' }, { id:'dahim', name:'다힘' }, { id:'story', name:'진로스토리텔러' }, { id:'ynbc-univ', name:'대학생미디어' },
  { id:'mascot', name:'마스코트' }, { id:'mulyuol', name:'물여울' }, { id:'halftime', name:'하프타임' }, { id:'ynbc', name:'청소년방송국' },
]; }
