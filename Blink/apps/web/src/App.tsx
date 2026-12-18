import { useForegroundRefresh } from './foregroundRefresh';

import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';

import './App.css';
import GoogleSignIn from './GoogleSignIn';
import RouteLoadBoundary from './RouteLoadBoundary';
import BlinkLoading from './BlinkLoading';
import { BlinkIcon, type BlinkIconName } from './BlinkIcon';
import './MomentCreative.css';
import { FACE_FILTERS, loadFaceLandmarker, paintFaceFilter, type FaceFilter, type FacePoint } from './MomentFaceFilters';
import { MUSIC_TRACKS, makeMusicUrl, makeMusicUrlSync, musicTrack } from './MomentMusic';
import MomentActions from './MomentActions';

import { BlinkCallingHost, blinkCalls } from './BlinkCalling';
import { NotesRow, useActiveCheckins } from './CheckinPreview';

const ExplorePage = lazy(() => import('./ExplorePage'));
const PasswordRecovery = lazy(() => import('./PasswordRecovery'));
const SecretsPage = lazy(() => import('./SecretsPage'));
const HeartPage = lazy(() => import('./HeartPage'));
const ExchangePage = lazy(() => import('./exchnagePage'));
const ExchangePostPage = lazy(() => import('./ExchangePostPage'));
const ProfilePage = lazy(() => import('./ProfilePage'));
const FriendsPage = lazy(() => import('./FriendsPage'));
const PublicProfilePage = lazy(() => import('./PublicProfilePage'));
const InboxPage = lazy(() => import('./InboxPage'));
const ReelsPage = lazy(() => import('./ReelsPage'));
const ReelsUploader = lazy(() => import('./ReelsUploader'));
const CheckinsPage = lazy(() => import('./CheckinsPage'));
const IrlPage = lazy(() => import('./IrlPage'));
const BusinessMatchPage = lazy(() => import('./BusinessMatchPage'));
const BusinessDashboardPage = lazy(() => import('./BusinessDashboardPage'));
const CreatorDashboardPage = lazy(() => import('./CreatorDashboardPage'));
const TaskReviewPage = lazy(() => import('./TaskReviewPage'));
const CreatorTasksPage = lazy(() => import('./CreatorTasksPage'));
const TaskParticipationPage = lazy(() => import('./TaskParticipationPage'));
const BlinkWalletPage = lazy(() => import('./BlinkAccountActivity').then(module => ({ default: module.BlinkWalletPage })));
const BlinkNotificationsPage = lazy(() => import('./BlinkAccountActivity').then(module => ({ default: module.BlinkNotificationsPage })));
const BlinkSettingsPage = lazy(() => import('./BlinkAccountActivity').then(module => ({ default: module.BlinkSettingsPage })));

const API = (
  import.meta.env.VITE_API_URL || 'http://localhost:3000'
).replace(/\/$/, '');

type Theme = 'light' | 'dark';
type MediaKind = 'photo' | 'video';

type User = {
  id: string;
  name: string;
  email: string;
  phoneNumber?: string;
  avatarKey?: string | null;
};

type AuthResponse = {
  accessToken?: string;
  user?: User;
  message?: string | string[];
};

type ApiMoment = {
  id: string;
  senderId: string;
  mediaUrl: string;
  mediaType: MediaKind;
  caption: string | null;
  musicTrackId?: string | null;
  createdAt: string;
  sender?: {
    id: string;
    name: string;
    avatarKey?: string | null;
  };
};

type MomentViewer = {
  viewerId: string;
  name: string;
  viewedAt: string;
  avatarKey?: string | null;
};

type Route =
  | 'home'
  | 'explore'
  | 'profile'
  | 'public-profile'
  | 'connections'
  | 'reels'
  | 'reel-detail'
  | 'reel-create'
  | 'checkins'
  | 'irl'
  | 'secrets'
  | 'hearts'
  | 'business-match'
  | 'creator-dashboard'
  | 'task-reviews'
  | 'business-dashboard'
  | 'tasks'
  | 'task-detail'
  | 'task-participate'
  | 'settings'
  | 'inbox'
  | 'Exchange'
  | 'Exchange-post'
  | 'login'
  | 'recover'
  | 'wallet'
  | 'notifications'
  | 'business-settings'
  | 'signup';

const NAV: { label: string; icon: BlinkIconName; path: string }[] = [
  { label: 'Home', icon: 'home', path: '/home' },
  { label: 'Connections', icon: 'people', path: '/connections' },
  { label: 'Capture', icon: 'capture', path: '' },
  { label: 'Reels', icon: 'reels', path: '/reels' },
  { label: 'Explore', icon: 'explore', path: '/explore' },
];

function token(): string | null {
  return (
    localStorage.getItem('blink-access-token') ||
    sessionStorage.getItem('blink-access-token')
  );
}

function storedUser(): User | null {
  try {
    const raw =
      sessionStorage.getItem('blink-user') ||
      localStorage.getItem('blink-user');

    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

function asset(key?: string | null): string {
  if (!key) return '';

  return /^https?:\/\//i.test(key)
    ? key
    : `${API}${
        key.startsWith('/')
          ? key
          : `/uploads/${encodeURIComponent(key)}`
      }`;
}

function messageOf(
  data: { message?: string | string[] } | null,
  fallback: string,
): string {
  if (Array.isArray(data?.message)) {
    return data.message.join(', ');
  }

  return data?.message || fallback;
}

function routeFromPath(path: string): Route {
  if (/^\/inbox\/[^/]+$/.test(path)) return 'inbox';
  if (/^\/reels\/[^/]+$/.test(path) && path !== '/reels/create') return 'reel-detail';
  if (/^\/creator-dashboard\/reviews\/[^/]+$/.test(path)) return 'task-reviews';
  if (/^\/tasks\/[^/]+\/participate$/.test(path)) return 'task-participate';
  if (/^\/tasks\/[^/]+$/.test(path)) return 'task-detail';
  if (/^\/profile\/user\/[^/]+$/.test(path)) {
    return 'public-profile';
  }

  if (/^\/Exchange\/[^/]+$/.test(path)) {
    return 'Exchange-post';
  }

  const map: Record<string, Route> = {
    '/home': 'home',
    '/explore': 'explore',
    '/reels': 'reels',
    '/reels/create': 'reel-create',
    '/profile': 'profile',
    '/connections': 'connections',
    '/checkins': 'checkins',
    '/irl': 'irl',
    '/secrets': 'secrets',
    '/hearts': 'hearts',
    '/business-match': 'business-match',
    '/creator-dashboard': 'creator-dashboard',
    '/tasks': 'tasks',
    '/business-dashboard': 'business-dashboard',
    '/settings': 'settings',
    '/inbox': 'inbox',
    '/Exchange': 'Exchange',
    '/login': 'login',
    '/recover': 'recover',
    '/wallet': 'wallet',
    '/notifications': 'notifications',
    '/business-match/settings': 'business-settings',
    '/': 'signup',
  };

  return map[path] || 'signup';
}

export default function App() {
  // ROUTING AND THEME

  const [route, setRoute] = useState<Route>(() =>
    routeFromPath(window.location.pathname),
  );

  const [ExchangePostId, setExchangePostId] = useState<
    string | null
  >(
    () =>
      window.location.pathname.match(
        /^\/Exchange\/([^/]+)$/,
      )?.[1] ?? null,
  );

  const [publicProfileId, setPublicProfileId] = useState<
    string | null
  >(
    () =>
      window.location.pathname.match(
        /^\/profile\/user\/([^/]+)$/,
      )?.[1] ?? null,
  );

  const [theme, setTheme] = useState<Theme>(() =>
    localStorage.getItem('blink-theme') === 'dark'
      ? 'dark'
      : 'light',
  );

  const [user, setUser] = useState<User | null>(storedUser);
  const [inboxTargetFriendId, setInboxTargetFriendId] = useState<string | null>(null);

  // The socket survives in-app route transitions; only a login/logout change
  // replaces the call session. Browser-hidden tabs keep their socket alive
  // while open, but cannot receive calls once the tab/browser is terminated.
  useEffect(() => {
    blinkCalls.connect(token());
    return () => blinkCalls.disconnect();
  }, [user?.id]);

  // Keep cross-platform friend presence correct: an active Blink web member
  // should also appear online in the Android Messenger-style friend strip.
  // Presence is reported only while this tab is visible and authenticated.
  useEffect(() => {
    if (!user?.id) return;
    const ping = () => {
      if (document.visibilityState !== 'visible') return;
      const jwt = token();
      if (!jwt) return;
      void fetch(`${API}/inbox/presence/ping`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}` },
      }).catch(() => {
        // Older server deployments may not support presence yet.
      });
    };
    ping();
    const timer = window.setInterval(ping, 25000);
    document.addEventListener('visibilitychange', ping);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', ping);
    };
  }, [user?.id]);

  const [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState('');


  // REAL MOMENTS

  const [moments, setMoments] = useState<ApiMoment[]>([]);
  const [momentsLoading, setMomentsLoading] = useState(false);
  const [momentsError, setMomentsError] = useState('');
  const [visibleCount, setVisibleCount] = useState(35);

  const [selectedMomentId, setSelectedMomentId] = useState<
    string | null
  >(null);

  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewers, setViewers] = useState<MomentViewer[]>([]);
  const [viewersLoading, setViewersLoading] = useState(false);
  const [viewersError, setViewersError] = useState('');

  const [bpBalance, setBpBalance] = useState<number | null>(
    null,
  );

  const {
    items: checkins,
    loading: checkinsLoading,
  } = useActiveCheckins(route === 'home');

  // AUTHENTICATION

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authSuccess, setAuthSuccess] = useState('');

  // CAPTURE

  const [captureOpen, setCaptureOpen] = useState(false);

  const [captureMode, setCaptureMode] =
    useState<MediaKind>('photo');

  const [stream, setStream] = useState<MediaStream | null>(
    null,
  );

  const [capturedUrl, setCapturedUrl] = useState<
    string | null
  >(null);

  const [capturedKind, setCapturedKind] = useState<
    MediaKind | null
  >(null);

  const [galleryFile, setGalleryFile] = useState<File | null>(
    null,
  );

  const [caption, setCaption] = useState('');
  const [faceFilter, setFaceFilter] = useState<FaceFilter>('none');
  const [faceFilterError, setFaceFilterError] = useState('');
  const faceOverlayRef = useRef<HTMLCanvasElement | null>(null);
  const lastFaceRef = useRef<FacePoint[] | null>(null);
  const [musicChoice, setMusicChoice] = useState('');
  const [viewerMusicUrl, setViewerMusicUrl] = useState('');
  const [musicPlaying, setMusicPlaying] = useState(false);
  const captureMusicRef = useRef<HTMLAudioElement | null>(null);
  const captureTrackRequestRef = useRef(0);
  const viewerMusicRef = useRef<HTMLAudioElement | null>(null);
  const captureFilterScrollRef = useRef<HTMLDivElement | null>(null);
  const [recording, setRecording] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [captureMusicError, setCaptureMusicError] = useState('');
  const [uploading, setUploading] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraRequestRef = useRef(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const capturedUrlRef = useRef<string | null>(null);
  const cameraOpenRef = useRef(false);

  const touchStart = useRef<{
    x: number;
    y: number;
  } | null>(null);

  const selectedIndex = moments.findIndex(
    (moment) => moment.id === selectedMomentId,
  );

  const currentIndex = selectedIndex >= 0 ? selectedIndex : 0;

  const activeMoment = selectedMomentId
    ? moments.find((moment) => moment.id === selectedMomentId)
    : null;

  // THEME

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('blink-theme', theme);
  }, [theme]);

  // BROWSER HISTORY

  useEffect(() => {
    const onPop = () => {
      const path = window.location.pathname;

      setRoute(routeFromPath(path));

      setExchangePostId(
        path.match(/^\/Exchange\/([^/]+)$/)?.[1] ?? null,
      );

      setPublicProfileId(
        path.match(/^\/profile\/user\/([^/]+)$/)?.[1] ?? null,
      );

      setMenuOpen(false);
      setSelectedMomentId(null);
      setCaptureOpen(false);
    };

    window.addEventListener('popstate', onPop);

    return () => {
      window.removeEventListener('popstate', onPop);
    };
  }, []);

  function goTo(path: string) {
    if (path !== '/inbox') setInboxTargetFriendId(null);
    window.history.pushState({}, '', path);

    setRoute(routeFromPath(path));

    setExchangePostId(
      path.match(/^\/Exchange\/([^/]+)$/)?.[1] ?? null,
    );

    setPublicProfileId(
      path.match(/^\/profile\/user\/([^/]+)$/)?.[1] ?? null,
    );

    setMenuOpen(false);
    setSelectedMomentId(null);
    setCaptureOpen(false);

    window.scrollTo(0, 0);
  }

  function openPublicProfile(id: string) {
    goTo(`/profile/user/${encodeURIComponent(id)}`);
  }

  function openExchangePost(id: string) {
    goTo(`/Exchange/${encodeURIComponent(id)}`);
  }

  function toggleTheme() {
    setTheme((current) =>
      current === 'light' ? 'dark' : 'light',
    );
  }

  function logout() {
    ['blink-access-token', 'blink-user'].forEach((key) => {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    });

    setUser(null);
    setMoments([]);
    setBpBalance(null);

    closeCapture();
    goTo('/login');
  }

  // LOAD REAL MOMENTS

  async function loadMoments(silent = false) {
    const access = token();

    if (!access) {
      setMoments([]);
      return;
    }

    if (!silent) { setMomentsLoading(true); setMomentsError(''); }

    try {
      const response = await fetch(`${API}/moments`, {
        headers: {
          Authorization: `Bearer ${access}`,
        },
        cache: 'no-store',
      });

      const data: unknown = await response.json();

      if (!response.ok || !Array.isArray(data)) {
        throw new Error(
          `Moments couldn't load (${response.status})`,
        );
      }

      if (token() !== access) return;
      setMoments(data as ApiMoment[]);
      setMomentsError('');
    } catch (error) {
      if (silent || token() !== access) return;
      setMomentsError(
        error instanceof Error
          ? error.message
          : 'Unable to load Moments.',
      );
    } finally {
      if (!silent && token() === access) setMomentsLoading(false);
    }
  }

  // LOAD BP FROM EXISTING BLINK POINTS API

  async function loadWallet() {
    const access = token();
    if (!access) return;

    try {
      const response = await fetch(
        `${API}/secrets/points`,
        {
          headers: {
            Authorization: `Bearer ${access}`,
          },
          cache: 'no-store',
        },
      );

      if (!response.ok) return;

      const data = (await response.json()) as {
        points: number | string;
      };

      const balance = Number(data.points);

      if (Number.isFinite(balance)) {
        setBpBalance(balance);
      }
    } catch {
      // Retain the last known balance.
    }
  }

  // LOAD LOGGED-IN USER PROFILE IMAGE

  async function loadProfile() {
    const access = token();
    if (!access) return;

    try {
      const response = await fetch(`${API}/profile/me`, {
        headers: {
          Authorization: `Bearer ${access}`,
        },
        cache: 'no-store',
      });

      if (!response.ok) return;

      const profile = (await response.json()) as User;

      setUser(profile);

      sessionStorage.setItem(
        'blink-user',
        JSON.stringify(profile),
      );
    } catch {
      // Retain stored profile.
    }
  }

  useEffect(() => {
    if (route === 'home' && token()) {
      void loadMoments();
      void loadWallet();
      void loadProfile();
    }
  }, [route]);

  useForegroundRefresh(async () => {
    if (!momentsLoading) await loadMoments(true);
  }, route === 'home' && Boolean(token()));

  // Reflect verified BP from other sessions without requiring a manual page refresh.
  useEffect(() => {
    if (route !== 'home' || !token()) return;
    const refresh = () => void loadWallet();
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    const poll = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [route]);

  // MOMENT VIEWS

  async function recordView(id: string) {
    const access = token();
    if (!access) return;

    try {
      await fetch(
        `${API}/moments/${encodeURIComponent(id)}/view`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${access}`,
          },
        },
      );
    } catch {
      // Do not interrupt the viewer.
    }
  }

  async function openMoment(id: string) {
    const moment = moments.find((item) => item.id === id);
    if (!moment) return;

    setSelectedMomentId(id);
    setViewersOpen(false);

    if (moment.senderId !== user?.id) {
      await recordView(id);
    }
  }

  function changeMoment(direction: number) {
    if (moments.length === 0) return;

    const next =
      moments[
        (currentIndex + direction + moments.length) %
          moments.length
      ];

    void openMoment(next.id);
  }

  async function loadViewers(id: string) {
    const access = token();
    if (!access) return;

    setViewersOpen(true);
    setViewersLoading(true);
    setViewersError('');
    setViewers([]);

    try {
      const response = await fetch(
        `${API}/moments/${encodeURIComponent(id)}/views`,
        {
          headers: {
            Authorization: `Bearer ${access}`,
          },
        },
      );

      if (!response.ok) {
        throw new Error(
          `Unable to load viewers (${response.status})`,
        );
      }

      setViewers(
        (await response.json()) as MomentViewer[],
      );
    } catch (error) {
      setViewersError(
        error instanceof Error
          ? error.message
          : 'Viewers unavailable.',
      );
    } finally {
      setViewersLoading(false);
    }
  }

  // CAMERA

  function stopCamera() {
    cameraRequestRef.current += 1;

    cameraStreamRef.current
      ?.getTracks()
      .forEach((track) => track.stop());

    cameraStreamRef.current = null;
    setStream(null);
  }

  async function startCamera() {
    const requestId = ++cameraRequestRef.current;

    setCameraError('');

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera access requires HTTPS or localhost.',
      );
      return;
    }

    try {
      const video: MediaTrackConstraints = {
        facingMode: { ideal: captureMode === 'photo' ? 'user' : 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      };

      let next: MediaStream;

      try {
        next = await navigator.mediaDevices.getUserMedia({
          video,
          audio: captureMode === 'video',
        });
      } catch {
        next = await navigator.mediaDevices.getUserMedia({
          video,
          audio: false,
        });
      }

      if (
        requestId !== cameraRequestRef.current ||
        !cameraOpenRef.current
      ) {
        next.getTracks().forEach((track) => track.stop());
        return;
      }

      cameraStreamRef.current
        ?.getTracks()
        .forEach((track) => track.stop());

      cameraStreamRef.current = next;
      setStream(next);
    } catch {
      if (requestId === cameraRequestRef.current) {
        setCameraError(
          'Camera unavailable. Allow permission or choose Gallery.',
        );
      }
    }
  }

  useEffect(() => {
    cameraOpenRef.current = captureOpen;

    if (
      route !== 'home' ||
      !captureOpen ||
      capturedUrl
    ) {
      stopCamera();
      return;
    }

    void startCamera();

    return () => {
      stopCamera();
    };
  }, [route, captureOpen, capturedUrl, captureMode]);

  useEffect(() => {
    if (!videoRef.current || !stream || capturedUrl) return;

    videoRef.current.srcObject = stream;

    void videoRef.current.play().catch(() => {});
  }, [stream, captureOpen, capturedUrl]);

  // Face landmark effects are only active for live photo capture.
  useEffect(() => {
    const overlay = faceOverlayRef.current;
    const video = videoRef.current;
    if (!overlay || !video || !stream || !captureOpen || capturedUrl ||
        captureMode !== 'photo' || faceFilter === 'none') {
      lastFaceRef.current = null;
      overlay?.getContext('2d')?.clearRect(0, 0, overlay.width, overlay.height);
      return;
    }
    let alive = true;
    let request = 0;
    let lastFrame = -1;
    setFaceFilterError('');
    void loadFaceLandmarker().then((detector) => {
      if (!alive) return;
      let lastDetectAt = 0;
      const frame = (now: number) => {
        if (!alive) return;
        request = requestAnimationFrame(frame);
        if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
        // Avoid resetting canvas every frame: it destroys frame buffers and
        // causes flicker. Face tracking runs at most ~12 FPS on modest phones.
        if (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight) {
          overlay.width = video.videoWidth;
          overlay.height = video.videoHeight;
        }
        const ctx = overlay.getContext('2d');
        if (!ctx) return;
        if (video.currentTime !== lastFrame && now - lastDetectAt > 80) {
          lastFrame = video.currentTime;
          lastDetectAt = now;
          try {
            lastFaceRef.current = detector.detectForVideo(video, now).faceLandmarks[0] ?? null;
          } catch {
            lastFaceRef.current = null;
          }
        }
        ctx.clearRect(0, 0, overlay.width, overlay.height);
        paintFaceFilter(ctx, lastFaceRef.current, faceFilter, overlay.width, overlay.height);
      };
      request = requestAnimationFrame(frame);
    }).catch(() => {
      if (alive) setFaceFilterError('Face tracking needs an internet connection for its first model download. Choose Original to capture without a filter.');
    });
    return () => {
      alive = false;
      cancelAnimationFrame(request);
      overlay.getContext('2d')?.clearRect(0, 0, overlay.width, overlay.height);
      lastFaceRef.current = null;
    };
  }, [stream, captureOpen, capturedUrl, captureMode, faceFilter]);

  // Picking a soundtrack starts the preview immediately; no player controls.
  // The audio element stays mounted throughout camera/review mode transitions.
  function chooseCaptureMusic(trackId: string) {
    ++captureTrackRequestRef.current;
    setMusicChoice(trackId);
    setCaptureMusicError('');
    const audio = captureMusicRef.current;
    if (audio) { audio.pause(); audio.removeAttribute('src'); audio.load(); }
    if (!trackId || !captureOpen) return;
    try {
      // Playback starts inside the user's actual click, before any async step.
      const url = makeMusicUrlSync(trackId);
      if (!audio) return;
      audio.src = url;
      audio.volume = 0.55;
      audio.loop = true;
      void audio.play().catch(() => {
        setCaptureMusicError('Preview paused by your browser. Press Play preview to start the soundtrack.');
      });
    } catch {
      setCaptureMusicError('Unable to prepare this soundtrack. Try another track.');
    }
  }

  useEffect(() => {
    if (!capturedUrl) captureMusicRef.current?.pause();
  }, [capturedUrl]);

  useEffect(() => {
    let alive = true;
    setViewerMusicUrl('');
    setMusicPlaying(false);
    if (!activeMoment?.musicTrackId) return;
    void makeMusicUrl(activeMoment.musicTrackId).then((url) => {
      if (alive) setViewerMusicUrl(url);
    });
    return () => { alive = false; };
  }, [activeMoment?.id, activeMoment?.musicTrackId]);

  // Audio plays as a sidecar, preserving the video and its original soundtrack.
  useEffect(() => {
    const audio = viewerMusicRef.current;
    if (!audio || !viewerMusicUrl || !activeMoment) return;
    audio.currentTime = 0;
    void audio.play().then(() => setMusicPlaying(true)).catch(() => setMusicPlaying(false));
    return () => { audio.pause(); };
  }, [viewerMusicUrl, activeMoment?.id]);


  useEffect(() => {
    return () => {
      cameraStreamRef.current
        ?.getTracks()
        .forEach((track) => track.stop());

      if (capturedUrlRef.current?.startsWith('blob:')) {
        URL.revokeObjectURL(capturedUrlRef.current);
      }
    };
  }, []);

  function setPreview(url: string | null) {
    if (capturedUrlRef.current?.startsWith('blob:')) {
      URL.revokeObjectURL(capturedUrlRef.current);
    }

    capturedUrlRef.current = url;
    setCapturedUrl(url);
  }

  function closeCapture() {
    cameraOpenRef.current = false;

    const recorder = recorderRef.current;

    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = null;
      recorder.stop();
    }

    recorderRef.current = null;

    stopCamera();
    setPreview(null);

    setCaptureOpen(false);
    setCapturedKind(null);
    setGalleryFile(null);
    setCaption('');
    setCameraError('');
    setRecording(false);
    setCaptureMode('photo');
    setFaceFilter('none');
    setFaceFilterError('');
    setMusicChoice('');
    setCaptureMusicError('');
    ++captureTrackRequestRef.current;
    captureMusicRef.current?.pause();
  }

  function discardCapture() {
    setPreview(null);
    setGalleryFile(null);
    setCapturedKind(null);
    setCameraError('');
  }

  function openCapture() {
    setMenuOpen(false);
    setSelectedMomentId(null);
    setCaptureMode('photo');
    setGalleryFile(null);
    setCapturedKind(null);
    setPreview(null);
    setCaption('');
    setFaceFilter('none');
    setFaceFilterError('');
    setMusicChoice('');
    setCaptureMusicError('');
    ++captureTrackRequestRef.current;
    captureMusicRef.current?.pause();
    setCameraError('');
    setCaptureOpen(true);
  }

  function capturePhoto() {
    const video = videoRef.current;
    const canvas = canvasRef.current;

    if (!video || !canvas || video.videoWidth === 0) {
      setCameraError('Camera is not ready.');
      return;
    }

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const context = canvas.getContext('2d');

    if (!context) {
      setCameraError('Unable to capture image.');
      return;
    }

    context.save();
    // Photo mode uses the front camera and matches its mirrored preview.
    context.translate(canvas.width, 0);
    context.scale(-1, 1);
    context.drawImage(video, 0, 0);
    context.restore();

    if (faceFilter !== 'none') {
      if (!lastFaceRef.current) {
        setCameraError('Move your face into the frame to apply this filter, or choose Original.');
        return;
      }
      paintFaceFilter(context, lastFaceRef.current, faceFilter, canvas.width, canvas.height, true);
    }
    setPreview(canvas.toDataURL('image/jpeg', 0.93));
    setCapturedKind('photo');

    stopCamera();
  }

  function startRecording() {
    if (!stream || !('MediaRecorder' in window)) {
      setCameraError(
        'Video recording is not supported.',
      );
      return;
    }

    try {
      const mime = [
        'video/webm;codecs=vp8,opus',
        'video/webm',
        'video/mp4',
      ].find((type) =>
        MediaRecorder.isTypeSupported(type),
      );

      const recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);

      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const type =
          recorder.mimeType.split(';')[0] ||
          chunksRef.current[0]?.type.split(';')[0] ||
          'video/webm';

        const blob = new Blob(chunksRef.current, {
          type,
        });

        if (blob.size) {
          setPreview(URL.createObjectURL(blob));
          setCapturedKind('video');
        } else {
          setCameraError(
            'No video recorded. Please try again.',
          );
        }

        setRecording(false);
        stopCamera();
      };

      recorderRef.current = recorder;

      recorder.start(250);
      setRecording(true);
    } catch {
      setCameraError('Could not start recording.');
    }
  }

  function captureAction() {
    if (captureMode === 'photo') {
      capturePhoto();
    } else if (recording) {
      if (recorderRef.current?.state === 'recording') {
        recorderRef.current.stop();
      }

      setRecording(false);
    } else {
      startRecording();
    }
  }

  function selectGallery(file: File | undefined) {
    if (!file) return;

    const kind: MediaKind | null =
      /^image\/(jpeg|png|webp)$/.test(file.type)
        ? 'photo'
        : /^video\/(webm|mp4|quicktime)$/.test(file.type)
          ? 'video'
          : null;

    if (!kind) {
      setCameraError(
        'Please choose JPG, PNG, WebP, MP4, WebM or MOV.',
      );
      return;
    }

    if (file.size > 50 * 1024 * 1024) {
      setCameraError(
        'Maximum upload size is 50 MB.',
      );
      return;
    }

    stopCamera();
    setFaceFilter('none');
    setFaceFilterError('');

    setGalleryFile(file);
    setCapturedKind(kind);
    setPreview(URL.createObjectURL(file));
    setCameraError('');
  }

  // PUBLISH A REAL MOMENT

  async function publishMoment() {
    if (!capturedUrl || !capturedKind || uploading) {
      return;
    }

    const access = token();

    if (!access) {
      setCameraError('Please sign in again.');
      return;
    }

    setUploading(true);
    setCameraError('');

    try {
      let file = galleryFile;

      if (!file) {
        const response = await fetch(capturedUrl);
        const blob = await response.blob();

        if (!blob.size) {
          throw new Error('Captured media is empty.');
        }

        const mime =
          blob.type.split(';')[0] ||
          (capturedKind === 'photo'
            ? 'image/jpeg'
            : 'video/webm');

        const extension =
          mime === 'image/png'
            ? 'png'
            : mime === 'image/webp'
              ? 'webp'
              : mime === 'video/mp4'
                ? 'mp4'
                : mime === 'video/quicktime'
                  ? 'mov'
                  : mime === 'video/webm'
                    ? 'webm'
                    : 'jpg';

        file = new File(
          [blob],
          `moment-${Date.now()}.${extension}`,
          { type: mime },
        );
      }

      if (file.size > 50 * 1024 * 1024) {
        throw new Error(
          'Maximum upload size is 50 MB.',
        );
      }

      const form = new FormData();

      form.append('file', file);
      form.append('caption', caption.trim());
      if (musicChoice) form.append('musicTrackId', musicChoice);

      const response = await fetch(
        `${API}/moments/upload`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${access}`,
          },
          body: form,
        },
      );

      const result = (await response
        .json()
        .catch(() => null)) as {
          earnedBp?: number;
          message?: string | string[];
        } | null;

      if (!response.ok) {
        throw new Error(
          messageOf(
            result,
            `Upload failed (${response.status})`,
          ),
        );
      }

      closeCapture();

      await Promise.all([
        loadMoments(),
        loadWallet(),
      ]);

      setNotice(
        result?.earnedBp === 0.5
          ? 'Moment published! +0.5 BP earned 🧡'
          : 'Your Moment was published.',
      );
    } catch (error) {
      setCameraError(
        error instanceof Error
          ? error.message
          : 'Unable to publish Moment.',
      );
    } finally {
      setUploading(false);
    }
  }

  // LOGIN AND REGISTRATION

  async function submitAuth(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    setAuthError('');
    setAuthSuccess('');

    const isLogin = route === 'login';

    if (password.length < 8 || password.length > 72) {
      setAuthError(
        'Password must be 8–72 characters.',
      );
      return;
    }

    if (
      !isLogin &&
      (name.trim().length < 2 ||
        name.trim().length > 80)
    ) {
      setAuthError(
        'Name must be 2–80 characters.',
      );
      return;
    }

    if (
      !isLogin &&
      !/^\+?[0-9]{10,15}$/.test(phone.trim())
    ) {
      setAuthError('Enter a valid phone number.');
      return;
    }

    setAuthLoading(true);

    try {
      const response = await fetch(
        `${API}${
          isLogin ? '/auth/login' : '/auth/register'
        }`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(
            isLogin
              ? {
                  email: email.trim(),
                  password,
                }
              : {
                  name: name.trim(),
                  email: email.trim(),
                  phoneNumber: phone.trim(),
                  password,
                },
          ),
        },
      );

      const data = (await response
        .json()
        .catch(() => null)) as AuthResponse | null;

      if (!response.ok) {
        throw new Error(
          messageOf(data, 'Unable to authenticate.'),
        );
      }

      if (isLogin) {
        if (!data?.accessToken) {
          throw new Error(
            'Login response has no access token.',
          );
        }

        const storage = rememberMe
          ? localStorage
          : sessionStorage;

        const otherStorage = rememberMe
          ? sessionStorage
          : localStorage;

        storage.setItem(
          'blink-access-token',
          data.accessToken,
        );

        otherStorage.removeItem(
          'blink-access-token',
        );

        if (data.user) {
          sessionStorage.setItem(
            'blink-user',
            JSON.stringify(data.user),
          );

          setUser(data.user);
        }

        goTo('/home');
      } else {
        setAuthSuccess(
          'Account created! You can now sign in.',
        );

        setName('');
        setEmail('');
        setPhone('');
        setPassword('');
      }
    } catch (error) {
      setAuthError(
        error instanceof Error
          ? error.message
          : 'Unable to connect to Blink.',
      );
    } finally {
      setAuthLoading(false);
    }
  }

  // AUTH GUARD FOR ALL OTHER PAGES

  // The route is the source of truth, including direct links and browser Back.
  const activeNav = captureOpen ? 'Capture' : route === 'home' ? 'Home' :
    route === 'connections' || route === 'public-profile' ? 'Connections' :
    route.startsWith('reel') ? 'Reels' : 'Explore';

  // One shared bottom navigation for every authenticated Blink page.
  const sharedNavigation = (
<nav
          className="home-bottom-nav"
          aria-label="Main navigation"
        >
          {NAV.map((item) => (
            <button
              key={item.label}
              type="button"
              className={`bottom-nav-item ${
                activeNav === item.label ? 'selected' : ''
              } ${
                item.label === 'Capture'
                  ? 'capture-nav'
                  : ''
              }`}
              aria-label={item.label}
              aria-current={!captureOpen && activeNav === item.label ? 'page' : undefined}
              onClick={() =>
                item.label === 'Capture'
                  ? (route !== 'home' ? (goTo('/home'), openCapture()) : openCapture())
                  : goTo(item.path)
              }
            >
              <span className="nav-symbol">
                <BlinkIcon name={item.icon} size={23} />
              </span>

              <span className="nav-label">
                {item.label}
              </span>
            </button>
          ))}
        </nav>
  );


  const protectedScreen = (
    content: ReactNode,
    title: string,
  ) =>
    token() ? (
      <>
        <RouteLoadBoundary key={route}>
          <Suspense fallback={<BlinkLoading label={`Loading ${title}…`} />}>
            {content}
          </Suspense>
        </RouteLoadBoundary>
        {sharedNavigation}<BlinkCallingHost />
      </>
    ) : (
      <main className="blink-guard">
        <h1>Sign in to use {title}</h1>

        <button
          type="button"
          onClick={() => goTo('/login')}
        >
          Sign in →
        </button>
      </main>
    );

  // All existing feature destinations remain available from Explore.
  if (route === 'explore') return protectedScreen(
    <ExplorePage onNavigate={goTo} theme={theme} onToggleTheme={toggleTheme} />,
    'Explore Blink',
  );

  // OTHER EXISTING PAGES

  if (route === 'reels' || route === 'reel-detail') {
    const id = route === 'reel-detail'
      ? window.location.pathname.match(/^\/reels\/([^/]+)$/)?.[1] : undefined;
    return protectedScreen(
      <ReelsPage initialReelId={id ? decodeURIComponent(id) : undefined}
        currentUserId={user?.id ?? ''}
        theme={theme} onToggleTheme={toggleTheme}
        onBack={() => goTo('/home')}
        onCreate={() => goTo('/reels/create')}
        onOpenProfile={(id) => id === user?.id ? goTo('/profile') : openPublicProfile(id)} />,
      'Blink Reels',
    );
  }
  if (route === 'reel-create') return protectedScreen(
    <ReelsUploader theme={theme} onToggleTheme={toggleTheme}
      onBack={() => goTo('/reels')}
      onPublished={(reel) => goTo('/reels/' + encodeURIComponent(reel.id))} />,
    'Blink Reels Studio',
  );

  if (route === 'public-profile') {
    return protectedScreen(
      publicProfileId ? (
        <PublicProfilePage
          userId={decodeURIComponent(publicProfileId)}
          onBack={() => goTo('/connections')}
          onMyProfile={() => goTo('/profile')}
          onMessageFriend={(friendId) => {
            setInboxTargetFriendId(friendId);
            goTo('/inbox');
          }}
          onOpenReel={(id) => goTo('/reels/' + encodeURIComponent(id))}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      ) : (
        <main className="blink-guard">
          Profile not found.
        </main>
      ),
      'profiles',
    );
  }

  if (route === 'secrets') {
    return protectedScreen(
      <SecretsPage
        theme={theme}
        onToggleTheme={toggleTheme}
        onBack={() => goTo('/home')}
        onHearts={() => goTo('/hearts')}
      />,
      'Blink Secrets',
    );
  }

  if (route === 'hearts') {
    return protectedScreen(
      <HeartPage
        theme={theme}
        onToggleTheme={toggleTheme}
        onBack={() => goTo('/home')}
        onSecrets={() => goTo('/secrets')}
        onOpenProfile={openPublicProfile}
      />,
      'Blink Hearts',
    );
  }

  if (route === 'inbox') {
    return protectedScreen(
      <InboxPage
        onBack={() => goTo('/home')}
        initialFriendId={inboxTargetFriendId}
        initialConversationId={window.location.pathname.match(/^\/inbox\/([^/]+)$/)?.[1]}
        onInitialFriendHandled={() => setInboxTargetFriendId(null)}
        onOpenProfile={openPublicProfile}
        theme={theme}
        onToggleTheme={toggleTheme}
      />,
      'Inbox',
    );
  }

  if (route === 'task-reviews') {
    const id = window.location.pathname.match(/^\/creator-dashboard\/reviews\/([^/]+)$/)?.[1];
    if (id) return protectedScreen(
      <TaskReviewPage
        taskId={decodeURIComponent(id)}
        theme={theme}
        onToggleTheme={toggleTheme}
        onBack={() => goTo('/creator-dashboard')}
      />,
      'Task Reviews',
    );
  }

  if (route === 'creator-dashboard') {
    return protectedScreen(
      <CreatorDashboardPage
        theme={theme}
        onToggleTheme={toggleTheme}
        onBack={() => goTo('/settings')}
        onBrowse={() => goTo('/tasks')}
        onOpenTask={(id) => goTo('/tasks/' + encodeURIComponent(id))}
        onReviewTask={(id) => goTo('/creator-dashboard/reviews/' + encodeURIComponent(id))}
      />,
      'Creator Dashboard',
    );
  }

  if (route === 'business-dashboard') {
    return protectedScreen(
      <BusinessDashboardPage
        expectedType="COMPANY"
        onDiscover={() => goTo('/business-match')}
        theme={theme}
        onToggleTheme={toggleTheme}
        onBack={() => goTo('/settings')}
      />,
      'Business Dashboard',
    );
  }

  if (route === 'task-participate') {
    const taskId = window.location.pathname.match(/^\/tasks\/([^/]+)\/participate$/)?.[1];
    if (taskId) {
      return protectedScreen(
        <TaskParticipationPage
          taskId={decodeURIComponent(taskId)}
          theme={theme}
          onToggleTheme={toggleTheme}
          onBack={() => goTo('/tasks/' + taskId)}
          onBrowse={() => goTo('/tasks')}
        />,
        'Task Participation',
      );
    }
  }

  if (route === 'tasks' || route === 'task-detail') {
    return protectedScreen(
      <CreatorTasksPage
        taskId={route === 'task-detail'
          ? window.location.pathname.match(/^\/tasks\/([^/]+)$/)?.[1] ?? null
          : null}
        theme={theme}
        onToggleTheme={toggleTheme}
        onBack={() => goTo('/home')}
        onBrowse={() => goTo('/tasks')}
        onOpenTask={(id) => goTo('/tasks/' + encodeURIComponent(id))}
        onParticipate={(id) => goTo('/tasks/' + encodeURIComponent(id) + '/participate')}
        currentUserId={user?.id}
      />,
      'Blink Tasks',
    );
  }

  if (route === 'wallet') {
    return protectedScreen(
      <BlinkWalletPage
        apiBase={API} accessToken={token() || ''}
        theme={theme} onBack={() => goTo('/home')}
      />, 'BP Wallet',
    );
  }

  if (route === 'notifications') {
    return protectedScreen(
      <BlinkNotificationsPage
        apiBase={API} accessToken={token() || ''}
        theme={theme} onBack={() => goTo('/home')}
        onOpen={goTo}
      />, 'Notifications',
    );
  }

  if (route === 'settings') {
    return protectedScreen(
      <BlinkSettingsPage
        apiBase={API} accessToken={token() || ''} theme={theme}
        onBack={() => goTo('/home')} onOpen={goTo}
        onToggleTheme={toggleTheme} onLogout={logout}
      />, 'Settings',
    );
  }

  if (route === 'business-settings') {
    return protectedScreen(
      <BusinessMatchPage
        onOpenDashboard={(path) => goTo(path)}
        initialView="settings"
        onBack={() => goTo('/home')}
        theme={theme}
        onToggleTheme={toggleTheme}
      />,
      'settings',
    );
  }

  if (route === 'business-match') {
    return protectedScreen(
      <BusinessMatchPage
        onOpenDashboard={(path) => goTo(path)}
        onBack={() => goTo('/home')}
        theme={theme}
        onToggleTheme={toggleTheme}
      />,
      'Blink Business',
    );
  }

  if (route === 'irl') {
    return protectedScreen(
      <IrlPage
        onBack={() => goTo('/home')}
        theme={theme}
        onToggleTheme={toggleTheme}
      />,
      'IRL',
    );
  }

  if (route === 'checkins') {
    return protectedScreen(
      <CheckinsPage
        onBack={() => goTo('/home')}
        onOpenProfile={openPublicProfile}
        theme={theme}
        onToggleTheme={toggleTheme}
      />,
      'Check-Ins',
    );
  }

  if (route === 'connections') {
    return protectedScreen(
      <FriendsPage
        onOpenProfile={openPublicProfile}
        onMessageFriend={(friendId) => {
          setInboxTargetFriendId(friendId);
          goTo('/inbox');
        }}
        onBack={() => goTo('/home')}
        theme={theme}
        onToggleTheme={toggleTheme}
      />,
      'Connections',
    );
  }

  if (route === 'profile') {
    return protectedScreen(
      <ProfilePage
        onBack={() => goTo('/home')}
        onOpenProfile={openPublicProfile}
        onOpenReel={(id) => goTo('/reels/' + encodeURIComponent(id))}
        theme={theme}
        onToggleTheme={toggleTheme}
      />,
      'Profile',
    );
  }

  if (route === 'Exchange-post') {
    return protectedScreen(
      ExchangePostId ? (
        <ExchangePostPage
          postId={decodeURIComponent(ExchangePostId)}
          onBack={() => goTo('/Exchange')}
          onOpenProfile={openPublicProfile}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      ) : (
        <main className="blink-guard">
          Exchange post not found.
        </main>
      ),
      'Blink Services',
    );
  }

  if (route === 'Exchange') {
    return protectedScreen(
      <ExchangePage
        onBack={() => goTo('/home')}
        onOpenPost={openExchangePost}
        onOpenProfile={openPublicProfile}
        theme={theme}
        onToggleTheme={toggleTheme}
      />,
      'Blink Services',
    );
  }

  // HOMEPAGE

  if (route === 'home') {
    if (!token()) {
      return protectedScreen(<></>, 'Blink');
    }

    return (
      <main className="blink-home">
        <BlinkCallingHost />
        {/* HEADER */}

        <header className="home-header">
          <button
            type="button"
            className="icon-button menu-button"
            aria-label="Open menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span />
            <span />
            <span />
          </button>

          <a
            className="home-brand"
            href="/home"
            onClick={(event) => {
              event.preventDefault();
              goTo('/home');
            }}
          >
            <img
              src="/blink-logo.png"
              width={640}
              height={252}
              alt="Blink"
            />
          </a>

          <div className="home-header-right">
            {bpBalance !== null && (
              <span className="home-bp-pill">
                🟠 {bpBalance.toFixed(2)} BP
              </span>
            )}

            <button
              type="button"
              className="home-profile-button"
              aria-label="My profile"
              onClick={() => goTo('/profile')}
            >
              {user?.avatarKey ? (
                <img
                  src={asset(user.avatarKey)}
                  alt=""
                />
              ) : (
                <span>
                  {(user?.name || 'B')
                    .slice(0, 1)
                    .toUpperCase()}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* SIDE DRAWER */}

        {menuOpen && (
          <>
            <button
              type="button"
              className="menu-backdrop"
              aria-label="Close menu"
              onClick={() => setMenuOpen(false)}
            />

            <aside
              className="home-drawer"
              aria-label="Blink menu"
            >
              <div className="drawer-heading">
                <img
                  src="/blink-logo.png"
                  width={640}
                  height={252}
                  alt="Blink"
                />

                <button
                  type="button"
                  className="drawer-close"
                  aria-label="Close menu"
                  onClick={() => setMenuOpen(false)}
                >
                  ×
                </button>
              </div>

              <p className="drawer-label">
                EXPLORE BLINK
              </p>

              <button onClick={() => goTo('/explore')}>
                <BlinkIcon name="explore" /> <span>Explore all</span>
              </button>

              <button onClick={() => goTo('/inbox')}>
                <BlinkIcon name="message" /> <span>Inbox & calls</span>
              </button>

              <button onClick={() => goTo('/profile')}>
                👤 <span>My profile</span>
              </button>

              <button onClick={() => goTo('/Exchange')}>
                💱 <span>Blink Services</span>
              </button>

              <button onClick={() => goTo('/tasks')}>
                🎯 <span>Blink Tasks</span>
              </button>

              <button onClick={() => goTo('/secrets')}>
                🤫 <span>Blink Secrets</span>
              </button>

              <button onClick={() => goTo('/hearts')}>
                💖 <span>Blink Hearts</span>
              </button>

              <button
                onClick={() => goTo('/business-match')}
              >
                🤝 <span>Blink Business</span>
              </button>

              <p className="drawer-label drawer-section-label">
                YOUR SPACE
              </p>

              <button onClick={() => goTo('/notifications')}>
                🔔 <span>Notifications</span>
              </button>

              <button onClick={() => goTo('/wallet')}>
                ✦ <span>BP Wallet</span>
              </button>

              <button onClick={() => goTo('/settings')}>
                ⚙️ <span>Settings</span>
              </button>

              <button onClick={toggleTheme}>
                🌓
                <span>
                  {theme === 'light'
                    ? 'Dark mode'
                    : 'Light mode'}
                </span>
              </button>

              <div className="drawer-spacer" />

              <button
                className="drawer-logout"
                onClick={logout}
              >
                ↪ <span>Log out</span>
              </button>

              <p className="drawer-footnote">
                Your people. Your moments. Your Blink.
              </p>
            </aside>
          </>
        )}

        {/* COMPACT CHECKINS */}


{/* COMPACT CHECK-INS BAR */}
<section
  className="blink-ci-preview blink-ci-slim"
  aria-label="Friends' Check-Ins"
>
  <div className="blink-ci-preview-head">
    <div className="blink-ci-title">
      <h2>🧡 Check-Ins</h2>
      <p>What's happening now?</p>
    </div>

    <button
      type="button"
      className="blink-ci-write"
      onClick={() => goTo('/checkins')}
    >
      + Write note
    </button>

    <button
      type="button"
      className="blink-ci-seeall"
      onClick={() => goTo('/checkins')}
    >
      <strong>{checkins.length} active</strong>
      <span> · See all →</span>
    </button>
  </div>

  {checkinsLoading ? (
    <p className="blink-ci-preview-empty">
      Loading Check-Ins…
    </p>
  ) : checkins.length > 0 ? (
    <div className="blink-ci-notes-preview">
      <NotesRow
        items={checkins.slice(0, 8)}
        ownId={user?.id}
        showEmpty={false}
        onOpenProfile={(id) =>
          id === user?.id
            ? goTo('/profile')
            : openPublicProfile(id)
        }
      />
    </div>
  ) : null}
</section>


        {/* REAL MOMENTS */}

        <section
          className="home-feed"
          aria-label="Moments feed"
        >
          
{/* MOMENTS TITLE BAR */}
<div className="feed-heading blink-moment-title-row">
  <div className="blink-moment-heading-left">
    <p className="feed-eyebrow">
      YOUR PEOPLE, YOUR MOMENTS
    </p>

    <h1>
      Moments <span className="feed-spark">✦</span>
    </h1>
  </div>

  {/* Creation is accessible from the persistent Capture button. */}
</div>


          {momentsLoading && moments.length === 0 ? (
            <BlinkLoading label="Loading moments…" layout="moments" count={10} />
          ) : momentsError && moments.length === 0 ? (
            <div className="blink-moments-state">
              <span>⚠️</span>
              <h2>Couldn't load moments</h2>
              <p>{momentsError}</p>

              <button
                onClick={() => void loadMoments()}
              >
                Try again
              </button>
            </div>
          ) : moments.length === 0 ? (
            <div className="blink-moments-state">
              <span>📷</span>
              <h2>No moments yet</h2>

              <p>
                Be the first to share a real photo or
                video on Blink.
              </p>

              <button onClick={openCapture}>
                + Share a moment
              </button>

              <small>
                Earn 0.5 BP per published Moment
              </small>
            </div>
          ) : (
            <>
              <div className="moment-grid">
                {moments
                  .slice(0, visibleCount)
                  .map((moment) => (
                    <button
                      key={moment.id}
                      type="button"
                      className="moment-grid-card"
                      data-no-photo-preview
                      onClick={() =>
                        void openMoment(moment.id)
                      }
                      aria-label={`Open ${
                        moment.sender?.name ||
                        'Blink user'
                      }'s moment`}
                    >
                      {moment.mediaType === 'video' ? (
                        <video
                          className="moment-tile-image"
                          src={asset(moment.mediaUrl)}
                          muted
                          playsInline
                          preload="metadata"
                        />
                      ) : (
                        <img
                          className="moment-tile-image"
                          src={asset(moment.mediaUrl)}
                          alt=""
                          loading="lazy"
                        />
                      )}

                      <span className="grid-card-shade" />

                      <span className="grid-card-indicator">
                        {moment.mediaType === 'video'
                          ? '▶'
                          : '▧'}
                      </span>

                      <span className="grid-card-caption">
                        {moment.sender?.name ||
                          'Blink user'}
                      </span>
                    </button>
                  ))}
              </div>

              {visibleCount < moments.length && (
                <button
                  className="load-more-moments"
                  onClick={() =>
                    setVisibleCount(
                      (count) => count + 35,
                    )
                  }
                >
                  Load more moments
                </button>
              )}
            </>
          )}
        </section>

        {sharedNavigation}

        {/* FLOATING INBOX */}

        {!captureOpen && !activeMoment && (
          <button
            type="button"
            className="home-floating-inbox"
            onClick={() => goTo('/inbox')}
            aria-label="Open Inbox"
            title="Inbox"
          >
            ✉︎
          </button>
        )}

        {/* SUCCESS MESSAGE */}

        {notice && (
          <div
            className="home-toast"
            role="status"
          >
            {notice}

            <button
              type="button"
              onClick={() => setNotice('')}
              aria-label="Dismiss"
            >
              ×
            </button>
          </div>
        )}

        {/* FULL MOMENT VIEWER */}

        {activeMoment && (
          <div
            className="full-moment-view"
            role="dialog"
            aria-modal="true"
            aria-label="Moment viewer"
          >
            {activeMoment.mediaType === 'video' ? (
              <video
                className="full-moment-media"
                src={asset(activeMoment.mediaUrl)}
                controls
                autoPlay
                playsInline
                loop
              />
            ) : (
              <img
                data-no-photo-preview
                className="full-moment-media"
                src={asset(activeMoment.mediaUrl)}
                alt="Moment"
              />
            )}

            <div className="full-moment-shade" />

            <div className="full-moment-header">
              <button
                className="moment-author-profile-button"
                onClick={() =>
                  activeMoment.senderId === user?.id
                    ? goTo('/profile')
                    : openPublicProfile(
                        activeMoment.senderId,
                      )
                }
              >
                <span className="moment-avatar">
                  {(activeMoment.sender?.name || 'B')
                    .slice(0, 1)
                    .toUpperCase()}
                </span>

                <span className="moment-author">
                  <strong>
                    {activeMoment.sender?.name ||
                      'Blink user'}
                  </strong>

                  <span>
                    {new Date(
                      activeMoment.createdAt,
                    ).toLocaleString()}
                  </span>
                </span>
              </button>

              <button
                className="moment-close" data-dialog-close
                onClick={() =>
                  setSelectedMomentId(null)
                }
                aria-label="Close moment"
              >
                ×
              </button>
            </div>

            <p className="full-moment-caption">
              {activeMoment.caption || ''}
            </p>

            <div className="full-moment-controls" aria-label="Navigate Moments">
              <button className="moment-arrow previous" type="button" aria-label="Previous Moment"
                onClick={() => changeMoment(-1)}>
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>
              <button className="moment-arrow next" type="button" aria-label="Next Moment"
                onClick={() => changeMoment(1)}>
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M9 5l7 7-7 7" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>
            </div>
            {activeMoment.musicTrackId && musicTrack(activeMoment.musicTrackId) && (
              <div className="moment-soundtrack">
                {viewerMusicUrl && <audio ref={viewerMusicRef} src={viewerMusicUrl} loop preload="auto" />}
                <button type="button" className="moment-soundtrack-toggle"
                  aria-label={musicPlaying ? 'Pause Moment music' : 'Play Moment music'}
                  onClick={() => {
                    const audio = viewerMusicRef.current;
                    if (!audio) return;
                    if (audio.paused) void audio.play().then(() => setMusicPlaying(true)).catch(() => {});
                    else { audio.pause(); setMusicPlaying(false); }
                  }}>
                  <span aria-hidden="true">{musicPlaying ? '🔊' : '▶'}</span>
                  <span>♪ {musicTrack(activeMoment.musicTrackId)?.title}</span>
                </button>
              </div>
            )}

            {viewersOpen && (
              <div className="moment-viewers-panel">
                <div className="moment-viewers-heading">
                  <strong>
                    People who viewed this moment
                  </strong>

                  <button
                    onClick={() =>
                      setViewersOpen(false)
                    }
                    aria-label="Close viewers"
                  >
                    ×
                  </button>
                </div>

                {viewersLoading ? (
                  <p>Loading viewers…</p>
                ) : viewersError ? (
                  <p role="alert">
                    {viewersError}
                  </p>
                ) : viewers.length === 0 ? (
                  <p>No views yet.</p>
                ) : (
                  viewers.map((viewer) => (
                    <div
                      className="moment-viewer-row"
                      key={viewer.viewerId}
                    >
                      <span className="moment-viewer-avatar">
                        {viewer.name
                          .slice(0, 1)
                          .toUpperCase()}
                      </span>

                      <span>{viewer.name}</span>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Real reactions, comments, Blink Points and Inbox sharing */}
            <MomentActions
              key={activeMoment.id}
              momentId={activeMoment.id}
              caption={activeMoment.caption ?? ''}
              currentUserId={user?.id}
              momentOwnerId={activeMoment.senderId}
              onOpenProfile={(id) => {
                if (id === user?.id) {
                  goTo('/profile');
                } else {
                  openPublicProfile(id);
                }
              }}
              onBpTransferred={() => void loadWallet()}
              onShowViewers={activeMoment.senderId === user?.id
                ? () => void loadViewers(activeMoment.id)
                : undefined}
            />
          </div>
        )}

        {/* CAMERA MODAL */}

        {captureOpen && (
          <div
            className="capture-screen"
            role="dialog"
            aria-modal="true"
            aria-label="Create a Moment"
          >
            <audio ref={captureMusicRef} loop preload="auto" aria-hidden="true" />
            <div className="capture-topbar">
              <button
                type="button"
                className="capture-close" data-dialog-close
                onClick={closeCapture}
                aria-label="Close camera"
              >
                ×
              </button>

              <div className="capture-title">
                <h2>
                  {capturedUrl
                    ? 'Preview your Moment'
                    : 'Create a Moment'}
                </h2>

                <p>
                  Share something worth remembering
                </p>
              </div>

              <span className="capture-mode-label">
                {capturedKind?.toUpperCase() ||
                  captureMode.toUpperCase()}
              </span>
            </div>

            <div className="capture-workspace">
              <div
                className="capture-stage"
                onTouchStart={(event) => {
                  touchStart.current = {
                    x:
                      event.touches[0]?.clientX ??
                      0,
                    y:
                      event.touches[0]?.clientY ??
                      0,
                  };
                }}
                onTouchEnd={(event) => {
                  const start = touchStart.current;
                  const end =
                    event.changedTouches[0];

                  if (
                    start &&
                    end &&
                    !capturedUrl &&
                    !recording &&
                    Math.abs(
                      end.clientX - start.x,
                    ) > 55 &&
                    Math.abs(
                      end.clientX - start.x,
                    ) >
                      Math.abs(
                        end.clientY - start.y,
                      )
                  ) {
                    setCaptureMode(
                      end.clientX < start.x
                        ? 'video'
                        : 'photo',
                    );
                  }

                  touchStart.current = null;
                }}
              >
                {capturedUrl ? (
                  capturedKind === 'photo' ? (
                    <img
                      className="capture-preview"
                      src={capturedUrl}
                      alt="Captured photo"
                    />
                  ) : (
                    <video
                      className="capture-preview"
                      key={capturedUrl}
                      src={capturedUrl}
                      controls
                      playsInline
                      autoPlay
                      loop
                    />
                  )
                ) : (
                  <>
                    <video
                      ref={videoRef}
                      className={'capture-live-video' + (captureMode === 'photo' ? ' capture-mirrored' : '')}
                      autoPlay
                      muted
                      playsInline
                    />
                    {captureMode === 'photo' && faceFilter !== 'none' && (
                      <canvas ref={faceOverlayRef} className="capture-face-overlay" aria-hidden="true" />
                    )}
                  </>
                )}

                <canvas
                  ref={canvasRef}
                  hidden
                />

                {!capturedUrl &&
                  !stream &&
                  !cameraError && (
                    <p className="capture-status">
                      Starting camera…
                    </p>
                  )}

                {faceFilterError && !capturedUrl && captureMode === 'photo' && (
                  <div className="capture-filter-warning" role="status">{faceFilterError}</div>
                )}
                {cameraError && (
                  <div
                    className="capture-error"
                    role="alert"
                  >
                    <p>{cameraError}</p>

                    {!capturedUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          void startCamera()
                        }
                      >
                        Retry camera
                      </button>
                    )}
                  </div>
                )}

                {recording && (
                  <span className="recording-indicator">
                    ● Recording
                  </span>
                )}

                <span className="capture-corner tl" />
                <span className="capture-corner tr" />
                <span className="capture-corner bl" />
                <span className="capture-corner br" />
              </div>

              {!capturedUrl && captureMode === 'photo' && !recording && (
                <div className="capture-filters" aria-label="Photo face filters">
                  <div className="capture-feature-heading"><strong>✨ Blink AR Lenses</strong><small>Photo only · live face tracking</small></div>
                  <div className="capture-filter-navigator">
                    <button type="button" className="capture-filter-arrow" aria-label="Scroll lenses left" onClick={() => captureFilterScrollRef.current?.scrollBy({left:-240,behavior:'smooth'})}>‹</button>
                    <div className="capture-filter-scroll" ref={captureFilterScrollRef} role="region" aria-label="Blink AR lenses" tabIndex={0}>
                    {FACE_FILTERS.map((item) => (
                      <button key={item.id} type="button" className={'capture-filter-option' + (faceFilter === item.id ? ' selected' : '')}
                        aria-pressed={faceFilter === item.id}
                        onClick={() => { setFaceFilter(item.id); setFaceFilterError(''); setCameraError(''); }}>
                        <span aria-hidden="true">{item.icon}</span>
                        <small>{item.label}</small>
                      </button>
                    ))}
                    </div>
                    <button type="button" className="capture-filter-arrow" aria-label="Scroll lenses right" onClick={() => captureFilterScrollRef.current?.scrollBy({left:240,behavior:'smooth'})}>›</button>
                  </div>
                </div>
              )}
              {capturedUrl ? (
                <div className="capture-review">
                  <label htmlFor="moment-caption">
                    Caption (optional)
                  </label>

                  <textarea
                    id="moment-caption"
                    maxLength={500}
                    rows={2}
                    value={caption}
                    placeholder="What's happening in this moment?"
                    onChange={(event) =>
                      setCaption(
                        event.target.value,
                      )
                    }
                  />

                  <div className="capture-music">
                    <div className="capture-feature-heading"><strong>🎵 Add music</strong>
                      <small>For photos and videos · Blink Originals</small></div>
                    <div className="capture-music-list">
                      <button type="button" className={'capture-music-option' + (!musicChoice ? ' selected' : '')}
                        onClick={() => chooseCaptureMusic('')}>
                        <span>🔇</span><strong>No music</strong>
                      </button>
                      {MUSIC_TRACKS.map((track) => (
                        <button type="button" key={track.id}
                          aria-pressed={musicChoice === track.id}
                          className={'capture-music-option' + (musicChoice === track.id ? ' selected' : '')}
                          onClick={() => chooseCaptureMusic(track.id)}>
                          <span>{track.emoji}</span>
                          <strong>{track.title}</strong><small>{track.mood}</small>
                        </button>
                      ))}
                    </div>
                    {captureMusicError && <p className="capture-music-alert" role="alert">🔊 {captureMusicError}</p>}
                    {musicChoice && <div className="capture-music-preview" role="status">
                      <span className="capture-playing-bars" aria-hidden="true"><i/><i/><i/><i/></span>
                      <span>♪ {musicTrack(musicChoice)?.title} · Soundtrack selected</span>
                       <button type="button" className="capture-audio-retry" onClick={() => {
                         const player = captureMusicRef.current;
                         if (!player) return;
                         player.currentTime = 0;
                         void player.play().then(() => setCaptureMusicError('')).catch(() => setCaptureMusicError('Allow audio in your browser, then tap Play preview.'));
                       }}>▶ Play preview</button>
                      <small>Choose another track or No music to stop.</small>
                    </div>}
                    <p className="capture-music-note">Music plays with this Moment in Blink. Original video sound stays intact; no copyrighted catalog songs are used.</p>
                  </div>
                  <div className="capture-review-actions">
                    <button
                      type="button"
                      className="capture-discard"
                      disabled={uploading}
                      onClick={discardCapture}
                    >
                      ↻ Retake
                    </button>

                    <button
                      type="button"
                      className="capture-post"
                      disabled={uploading}
                      onClick={() =>
                        void publishMoment()
                      }
                    >
                      {uploading
                        ? 'Publishing…'
                        : 'Publish Moment →'}
                    </button>
                  </div>

                  <p className="capture-reward-note">
                    ✦ Earn +0.5 BP when a Moment is
                    published successfully
                  </p>
                </div>
              ) : (
                <div className="capture-controls">
                  <div className="capture-mode-switch">
                    <button
                      className={
                        captureMode === 'photo'
                          ? 'active'
                          : ''
                      }
                      disabled={recording}
                      onClick={() =>
                        setCaptureMode('photo')
                      }
                    >
                      📷 Photo
                    </button>

                    <button
                      className={
                        captureMode === 'video'
                          ? 'active'
                          : ''
                      }
                      disabled={recording}
                      onClick={() =>
                        setCaptureMode('video')
                      }
                    >
                      🎥 Video
                    </button>
                  </div>

                  <div className="capture-action-row">
                    <label className="capture-gallery-button capture-gallery-upgraded">
                      <span className="capture-gallery-art" aria-hidden="true">▧</span>
                      <span className="capture-gallery-copy"><strong>Gallery</strong><small>Browse photos &amp; videos</small></span>
                      <span className="capture-gallery-arrow" aria-hidden="true">↗</span>

                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
                        disabled={recording}
                        hidden
                        onChange={(event) => {
                          selectGallery(
                            event.target.files?.[0],
                          );

                          event.target.value = '';
                        }}
                      />
                    </label>

                    <button
                      className={`capture-shutter ${
                        captureMode === 'video'
                          ? 'video-mode'
                          : ''
                      } ${
                        recording
                          ? 'recording'
                          : ''
                      }`}
                      type="button"
                      disabled={
                        !stream && !recording
                      }
                      onClick={captureAction}
                      aria-label={
                        recording
                          ? 'Stop recording'
                          : captureMode === 'photo'
                            ? 'Take photo'
                            : 'Start recording'
                      }
                    >
                      <span />
                    </button>

                    <span className="capture-side-placeholder" />
                  </div>

                  <p className="capture-instruction">
                    {captureMode === 'photo'
                      ? 'Tap to take a photo'
                      : recording
                        ? 'Tap to finish recording'
                        : 'Tap to record a video'}
                  </p>

                  <p className="capture-swipe-hint">
                    Swipe to switch modes
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    );
  }

  if (route === 'recover') {
    return <RouteLoadBoundary key={route}><Suspense fallback={<BlinkLoading label="Loading account recovery…" layout="rows" />}><PasswordRecovery apiBase={API} onBack={() => goTo('/login')} /></Suspense></RouteLoadBoundary>;
  }

  // LOGIN / REGISTRATION SCREEN

  const isLogin = route === 'login';

  return (
    <main
      className={`auth-page ${
        isLogin
          ? 'login-page'
          : 'signup-page'
      }`}
    >
      <header className="site-header">
        <a
          className="brand"
          href="/"
          onClick={(event) => {
            event.preventDefault();
            goTo('/');
          }}
        >
          <img
            className="brand-logo"
            src="/blink-logo.png"
            width={640}
            height={252}
            alt="Blink"
          />
        </a>

        <button
          className="theme-toggle"
          type="button"
          onClick={toggleTheme}
        >
          {theme === 'light'
            ? '☾ Dark mode'
            : '☀ Light mode'}
        </button>
      </header>

      <aside className="blink-android-banner" aria-label="Blink Android app">
        <div className="blink-android-banner-copy">
          <h2>Get Blink for Android</h2>
          <p>Scan the QR code or open the official app download page.</p>
          <a className="blink-android-banner-link" href="/app/download/">Android download</a>
        </div>
        <img src="/app/download/blink-android-qr.png" alt="Scan to open the Blink Android download page" width={296} height={296} className="blink-android-banner-qr" />
      </aside>

      <div className="auth-layout">
        <section className="auth-hero">
          <p className="eyebrow">
            <span className="eyebrow-dot" />
            YOUR MOMENTS. YOUR PEOPLE.
          </p>

          <h1>
            {isLogin ? (
              <>
                Welcome back
                <br />
                to <span>Blink.</span>
              </>
            ) : (
              <>
                Life moves
                <br />
                fast. <span>Blink it.</span>
              </>
            )}
          </h1>

          <p className="hero-description">
            {isLogin
              ? 'Log in to continue sharing moments and reconnecting with your people.'
              : 'A little moment can mean everything. Connect with your people and share the moments worth remembering.'}
          </p>

          <div
            className="hero-art"
            aria-hidden="true"
          >
            <div className="art-orbit" />

            <div className="moment-card moment-card-back">
              <div className="moment-sun" />
              <div className="moment-mountains" />
            </div>

            <div className="moment-card moment-card-front">
              <div className="moment-scene">
                <span className="person person-one" />
                <span className="person person-two" />
                <span className="person person-three" />
                <span className="person person-four" />
              </div>

              <span className="moment-caption">
                Good vibes, together
              </span>
            </div>

            <span className="art-spark spark-one">
              ✦
            </span>

            <span className="art-spark spark-two">
              ✳
            </span>
          </div>

          <p className="hero-footer">
            <span className="eyebrow-dot" />
            Be present. Stay connected. · <a href="/about/">About Blink</a>
          </p>
        </section>

        <section className="auth-panel">
          <div className="auth-card">
            <p className="form-eyebrow">
              {isLogin
                ? 'LOG IN TO BLINK'
                : "LET'S GET STARTED"}
            </p>

            <h2>
              {isLogin
                ? 'Welcome back'
                : 'Create your account'}
            </h2>

            <p className="form-description">
              {isLogin
                ? 'Enter your details to sign in.'
                : 'Your next favorite moment starts here.'}
            </p>

            <form
              onSubmit={submitAuth}
              noValidate
            >
              {!isLogin && (
                <div className="form-field">
                  <label htmlFor="name">
                    Full name
                  </label>

                  <input
                    id="name"
                    value={name}
                    onChange={(event) =>
                      setName(event.target.value)
                    }
                    placeholder="What should we call you?"
                    autoComplete="name"
                    maxLength={80}
                    required
                  />
                </div>
              )}

              <div className="form-field">
                <label htmlFor="email">
                  Email address
                </label>

                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(event) =>
                    setEmail(event.target.value)
                  }
                  required
                />
              </div>

              {!isLogin && (
                <div className="form-field">
                  <label htmlFor="phone">
                    Phone number
                  </label>

                  <input
                    id="phone"
                    autoComplete="tel"
                    type="tel"
                    placeholder="+8801XXXXXXXXX"
                    value={phone}
                    onChange={(event) =>
                      setPhone(event.target.value)
                    }
                    required
                  />
                </div>
              )}

              <div className="form-field">
                <label htmlFor="password">
                  Password
                </label>

                <div className="password-wrap">
                  <input
                    id="password"
                    type={
                      showPassword
                        ? 'text'
                        : 'password'
                    }
                    autoComplete={
                      isLogin
                        ? 'current-password'
                        : 'new-password'
                    }
                    placeholder="Enter your password"
                    value={password}
                    onChange={(event) =>
                      setPassword(event.target.value)
                    }
                    minLength={8}
                    maxLength={72}
                    required
                  />

                  <button
                    className="show-password"
                    type="button"
                    onClick={() =>
                      setShowPassword(
                        (value) => !value,
                      )
                    }
                  >
                    {showPassword
                      ? 'Hide'
                      : 'Show'}
                  </button>
                </div>
              </div>

              {isLogin && (
                <div className="login-options">
                  <label className="remember-option">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(event) =>
                        setRememberMe(
                          event.target.checked,
                        )
                      }
                    />
                    Remember me
                  </label>

                  <button
                    className="text-link"
                    type="button"
                    onClick={() => goTo('/recover')}
                  >
                    Forgot password?
                  </button>
                </div>
              )}

              {authError && (
                <p
                  className="form-message form-error"
                  role="alert"
                >
                  {authError}
                </p>
              )}

              {authSuccess && (
                <p
                  className="form-message form-success"
                  role="status"
                >
                  {authSuccess}
                </p>
              )}

              <button
                className="submit-button"
                type="submit"
                disabled={authLoading}
              >
                {authLoading
                  ? 'Please wait…'
                  : isLogin
                    ? 'Sign in →'
                    : 'Create account →'}
              </button>

              <div className="form-divider">
                <span />
                <span>OR</span>
                <span />
              </div>

              <button
                className="secondary-button"
                type="button"
                onClick={() =>
                  goTo(
                    isLogin ? '/' : '/login',
                  )
                }
              >
                {isLogin
                  ? 'Create a new account'
                  : 'I already have an account'}
              </button>
            </form>

            <GoogleSignIn key={route} apiBase={API} disabled={authLoading} onAuthenticated={(data) => {
              const storage = rememberMe ? localStorage : sessionStorage;
              const other = rememberMe ? sessionStorage : localStorage;
              other.removeItem('blink-access-token');
              other.removeItem('blink-user');
              storage.setItem('blink-access-token', data.accessToken);
              sessionStorage.setItem('blink-user', JSON.stringify(data.user));
              setUser(data.user);
              setPassword('');
              setAuthError('');
              setAuthSuccess('');
              goTo('/home');
            }} />

            <p className="legal-copy">
              By continuing, you agree to our
              <br />
              <a href="/terms/">
                Terms of Service
              </a>{' '}
              and{' '}
              <a href="/privacy/">
                Privacy Policy
              </a>.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
