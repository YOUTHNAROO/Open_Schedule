/**
 * 데모용 Firebase 대체 — public/js/firebase.js 를 치환한다(import map).
 *
 * 데모에는 로그인 기능이 없다(요구사항). 대신 "이미 로그인된 체험 계정"으로
 * 즉시 시작하도록 onAuthStateChanged 가 고정 사용자 1명을 바로 흘려준다.
 * 실제 Firebase 네트워크 호출은 일절 하지 않는다.
 */
import { DEMO_USER } from './demo-seed.js';

const demoUser = { uid: DEMO_USER.id, email: DEMO_USER.email };

// 앱/DB 자리표시자 — 데모에서는 Firestore 경로를 타지 않는다.
const app = { options: {}, name: 'demo' };
const db = {};
const auth = { currentUser: demoUser };

function onAuthStateChanged(_auth, cb) {
  // 실제 SDK 처럼 다음 틱에 콜백(초기 렌더 순서를 동일하게 유지)
  setTimeout(() => { try { cb(demoUser); } catch (e) { console.error(e); } }, 0);
  return () => {};
}

// 로그인/회원가입/비밀번호 계열은 데모에서 호출될 일이 없지만,
// 혹시 호출되더라도 조용히 막아 화면이 깨지지 않게 한다.
const blocked = (what) => async () => { throw new Error(`데모에서는 ${what} 기능을 사용할 수 없습니다.`); };

const signInWithEmailAndPassword = blocked('로그인');
const createUserWithEmailAndPassword = blocked('회원가입');
const reauthenticateWithCredential = blocked('비밀번호 확인');
const updatePassword = blocked('비밀번호 변경');
async function signOut() { /* 데모: 로그아웃 없음 */ }

const EmailAuthProvider = { credential: () => ({}) };
const initializeApp = () => app;
const getAuth = () => auth;
const getFirestore = () => db;
const deleteApp = async () => {};

// Firestore 연산자 자리표시자 — 데모 경로에서는 실행되지 않는다.
const noop = () => ({});
const collection = noop, doc = noop, setDoc = async () => {}, getDoc = async () => ({ exists: () => false, data: () => null });
const getDocs = async () => ({ empty: true, docs: [] }), deleteDoc = async () => {};
const onSnapshot = () => () => {}, query = noop, orderBy = noop;
const runTransaction = async () => {}, serverTimestamp = () => new Date().toISOString();
const writeBatch = () => ({ set: noop, update: noop, delete: noop, commit: async () => {} });
const where = noop, limit = noop, addDoc = async () => ({}), arrayUnion = noop, updateDoc = async () => {};

export {
  app, db, auth, deleteApp,
  initializeApp, getAuth, getFirestore,
  collection, doc, setDoc, getDoc, getDocs, deleteDoc,
  onSnapshot, query, orderBy, runTransaction, serverTimestamp,
  writeBatch, where, limit, addDoc, arrayUnion, updateDoc,
  signInWithEmailAndPassword, signOut, onAuthStateChanged,
  createUserWithEmailAndPassword, EmailAuthProvider,
  reauthenticateWithCredential, updatePassword,
};
