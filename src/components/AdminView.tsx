import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import {
  Camera,
  CameraOff,
  Search,
  CheckCircle,
  CheckCircle2,
  Clock,
  User,
  ShieldCheck,
  ShieldAlert,
  TrendingDown,
  Check,
  X,
  Printer,
  Copy,
  QrCode,
  KeyRound,
  Gamepad2,
  Calendar,
  AlertCircle,
  Lock,
  Users,
  Phone,
  Eye,
  EyeOff,
  MessageCircle,
  RefreshCw,
  ArrowLeft,
  Trophy,
  Trash2,
  ChevronRight,
  ClipboardList,
  BarChart3,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import {
  UserProfile,
  RedeemVoucher,
  Transaction,
  UserAccount,
  MonthlyPassSurveyResponse,
} from '../types';
import { TransactionHistory } from './TransactionHistory';
import { AdminAccountDetail } from './AdminAccountDetail';
import { AdminSurveyResults } from './AdminSurveyResults';
import { soundEffects } from '../utils/audio';
import {
  STORE_NAME,
  loadStoredVouchers,
  saveStoredVouchers,
  getDynamicDailyStoreCode,
} from '../utils/storage';
import {
  isCurrentCalendarMonth,
  getCurrentMonthName,
  fetchCloudVoucher,
} from '../utils/firebase';
import {
  resolveVoucherOwnerFresh,
  analyzeDuplicateAccounts,
  cleanupDuplicateAccounts,
  DuplicateCleanupResult,
  normalizePhone,
  extractValidVe10Digits,
} from '../utils/auth';
import { APP_VERSION } from '../version';

interface AdminViewProps {
  user: UserProfile;
  vouchers: RedeemVoucher[];
  transactions: Transaction[];
  allAccounts?: Record<string, UserAccount>;
  monthlyPassSurveys?: Record<string, MonthlyPassSurveyResponse>;
  dailyStoreCode: string;
  onConfirmRedemption: (
    voucher: RedeemVoucher,
    resolvedOwner?: UserAccount | null
  ) => Promise<void> | void;
  initialSelectedVoucher?: RedeemVoucher | null;
  onSwitchToClientView?: () => void;
  onRefreshAccounts?: () => Promise<void> | void;
  onAdminAccountUpdated?: (
    updatedAccount: UserAccount,
    newTx?: Transaction,
    previousUsername?: string
  ) => void;
  onAdminAccountDeleted?: (deletedUsername: string) => void;
  onDeleteSurveyResponse?: (username: string) => Promise<boolean> | boolean;
}

export const AdminView: React.FC<AdminViewProps> = ({
  user,
  vouchers,
  transactions,
  allAccounts,
  monthlyPassSurveys,
  dailyStoreCode,
  onConfirmRedemption,
  initialSelectedVoucher,
  onSwitchToClientView,
  onRefreshAccounts,
  onAdminAccountUpdated,
  onAdminAccountDeleted,
  onDeleteSurveyResponse,
}) => {
  const [adminTab, setAdminTab] = useState<'scanner' | 'poster' | 'accounts' | 'surveys'>('scanner');
  const [selectedAccountUsername, setSelectedAccountUsername] = useState<string | null>(null);
  const [deletedAccountNotice, setDeletedAccountNotice] = useState<{
    username: string;
    name: string;
  } | null>(null);
  const [accountSearch, setAccountSearch] = useState<string>('');
  const [hiddenPasswords, setHiddenPasswords] = useState<Record<string, boolean>>({});
  const [copiedAccountKey, setCopiedAccountKey] = useState<string | null>(null);
  const [refreshingAccounts, setRefreshingAccounts] = useState<boolean>(false);
  const [isCleanupModalOpen, setIsCleanupModalOpen] = useState<boolean>(false);
  const [isCleaningDuplicates, setIsCleaningDuplicates] = useState<boolean>(false);
  const [cleanupError, setCleanupError] = useState<string | null>(null);
  const [cleanupSummary, setCleanupSummary] = useState<DuplicateCleanupResult | null>(null);
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState<string>('');
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selectedVoucher, setSelectedVoucher] = useState<RedeemVoucher | null>(null);
  const [ownerLiveAccount, setOwnerLiveAccount] = useState<UserAccount | null>(null);
  const [loadingOwnerBalance, setLoadingOwnerBalance] = useState<boolean>(false);
  const [isSearchingCode, setIsSearchingCode] = useState<boolean>(false);
  const [isConfirmingRedemption, setIsConfirmingRedemption] = useState<boolean>(false);
  const [redemptionError, setRedemptionError] = useState<string | null>(null);
  const [successReceipt, setSuccessReceipt] = useState<{
    code: string;
    userName: string;
    minutes: number;
    remaining: number;
  } | null>(null);

  // Poster states
  const [posterQrUrl, setPosterQrUrl] = useState<string>('');
  const [copiedPosterUrl, setCopiedPosterUrl] = useState<boolean>(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const scanLoopRef = useRef<number | null>(null);
  const resolvingScanRef = useRef<boolean>(false);

  // Normalize code for resilient matching (removes hyphens, spaces, lowercasing)
  const normalize = (codeStr: string) =>
    codeStr.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

  // Live voucher lookup directly from Firebase first, with local fallback and QR JSON parsing
  const findVoucherLive = useCallback(
    async (input: string): Promise<RedeemVoucher | null> => {
      if (!input) return null;
      const cleanInput = input.trim();

      // 1. Try parsing JSON payload if input is from a QR string
      let targetCode = cleanInput;
      let qrPayload: {
        voucherCode?: string;
        code?: string;
        userId?: string;
        userKey?: string;
        userName?: string;
        minutes?: number;
        createdAt?: number;
        expiresAt?: number;
      } | null = null;

      try {
        const parsed = JSON.parse(cleanInput);
        if (parsed && typeof parsed === 'object') {
          qrPayload = parsed;
          if (parsed.voucherCode) targetCode = parsed.voucherCode;
          else if (parsed.code) targetCode = parsed.code;
        }
      } catch {
        // Raw string code
      }

      const targetNorm = normalize(targetCode);

      // 2. Always query Firebase directly first so we get latest voucher status & exact minutes
      const cloudVoucher = await fetchCloudVoucher(targetCode);
      if (cloudVoucher) return cloudVoucher;

      // 3. Search in current props list
      const fromProps = vouchers.find(
        (v) =>
          normalize(v.code) === targetNorm ||
          normalize(v.id) === targetNorm ||
          v.code.toUpperCase() === targetCode.toUpperCase()
      );
      if (fromProps) return fromProps;

      // 4. Search in latest localStorage
      const stored = loadStoredVouchers();
      const fromStorage = stored.find(
        (v) =>
          normalize(v.code) === targetNorm ||
          normalize(v.id) === targetNorm ||
          v.code.toUpperCase() === targetCode.toUpperCase()
      );
      if (fromStorage) return fromStorage;

      // 5. Reconstruct from signed QR payload if valid QR data was scanned directly
      if (qrPayload && qrPayload.voucherCode && qrPayload.minutes && qrPayload.userName) {
        const reconstructed: RedeemVoucher = {
          id: `vch_${qrPayload.createdAt || Date.now()}`,
          code: String(qrPayload.voucherCode).toUpperCase(),
          userId: qrPayload.userId || '',
          userKey: qrPayload.userKey || qrPayload.userName,
          userName: qrPayload.userName,
          minutes: Number(qrPayload.minutes),
          createdAt: Number(qrPayload.createdAt || Date.now()),
          expiresAt: Number(qrPayload.expiresAt || Date.now() + 15 * 60 * 1000),
          status: 'pending',
        };
        return reconstructed;
      }

      return null;
    },
    [vouchers]
  );

  // Whenever a voucher is selected, fetch the owner's latest live balance directly from Firebase
  useEffect(() => {
    let cancelled = false;
    if (!selectedVoucher) {
      setOwnerLiveAccount(null);
      setRedemptionError(null);
      setLoadingOwnerBalance(false);
      return;
    }

    setLoadingOwnerBalance(true);
    setRedemptionError(null);
    resolveVoucherOwnerFresh(selectedVoucher)
      .then((freshAcc) => {
        if (!cancelled) {
          setOwnerLiveAccount(freshAcc);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingOwnerBalance(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedVoucher]);

  // Generate poster QR pointing directly to the official public production URL
  useEffect(() => {
    const publicAppUrl = 'https://sala-de-juegos-damihan.netlify.app/';

    QRCode.toDataURL(publicAppUrl, {
      width: 320,
      margin: 2,
      color: {
        dark: '#030712',
        light: '#ffffff',
      },
      errorCorrectionLevel: 'H',
    })
      .then((dataUrl) => {
        setPosterQrUrl(dataUrl);
      })
      .catch((err) => {
        console.error('Error generating poster QR', err);
      });
  }, []);

  // Pre-selected voucher from client view
  useEffect(() => {
    if (initialSelectedVoucher) {
      setSelectedVoucher(initialSelectedVoucher);
      setAdminTab('scanner');
      setSearchError(null);
      soundEffects.playBeep();
    }
  }, [initialSelectedVoucher]);

  // Handle camera video element binding
  useEffect(() => {
    if (cameraActive && mediaStreamRef.current && videoRef.current) {
      const video = videoRef.current;
      video.srcObject = mediaStreamRef.current;
      video.onloadedmetadata = () => {
        video.play().catch((err) => {
          console.warn('Video auto-playback warning:', err);
        });
      };
    }
  }, [cameraActive]);

  const stopCamera = useCallback(() => {
    soundEffects.playTick(0.9);
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (scanLoopRef.current) {
      cancelAnimationFrame(scanLoopRef.current);
      scanLoopRef.current = null;
    }
    setCameraActive(false);
  }, []);

  // Real-time Barcode/QR detection loop using jsQR + native BarcodeDetector
  useEffect(() => {
    let active = true;
    let canvas: HTMLCanvasElement | null = null;
    let lastScanTime = 0;

    const runScanner = async () => {
      if (!cameraActive || !videoRef.current) return;

      const video = videoRef.current;
      const now = Date.now();

      if (
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        now - lastScanTime > 150 &&
        !resolvingScanRef.current
      ) {
        lastScanTime = now;

        // 1. Try native BarcodeDetector if available
        if ('BarcodeDetector' in window) {
          try {
            const barcodeDetector = new (window as unknown as {
              BarcodeDetector: new (opts: { formats: string[] }) => {
                detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>;
              };
            }).BarcodeDetector({ formats: ['qr_code'] });

            const barcodes = await barcodeDetector.detect(video);
            if (barcodes && barcodes.length > 0 && active) {
              const raw = barcodes[0].rawValue;
              resolvingScanRef.current = true;
              try {
                const matched = await findVoucherLive(raw);
                if (matched && active) {
                  if (matched.status === 'redeemed') {
                    soundEffects.playError();
                    setSearchError(`El cupón ${matched.code} ya fue canjeado anteriormente.`);
                    stopCamera();
                    return;
                  }
                  soundEffects.playBeep();
                  setSelectedVoucher(matched);
                  setSearchError(null);
                  stopCamera();
                  return;
                }
              } finally {
                resolvingScanRef.current = false;
              }
            }
          } catch {
            // Native detector scan error, fallback to jsQR
          }
        }

        // 2. Robust cross-browser jsQR decoder fallback
        if (active && !resolvingScanRef.current) {
          try {
            if (!canvas) {
              canvas = document.createElement('canvas');
            }
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const qrCode = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (qrCode && qrCode.data && active) {
                const raw = qrCode.data;
                resolvingScanRef.current = true;
                try {
                  const matched = await findVoucherLive(raw);
                  if (matched && active) {
                    if (matched.status === 'redeemed') {
                      soundEffects.playError();
                      setSearchError(`El cupón ${matched.code} ya fue canjeado anteriormente.`);
                      stopCamera();
                      return;
                    }
                    soundEffects.playBeep();
                    setSelectedVoucher(matched);
                    setSearchError(null);
                    stopCamera();
                    return;
                  }
                } finally {
                  resolvingScanRef.current = false;
                }
              }
            }
          } catch {
            // jsQR frame error, continue
          }
        }
      }

      if (active && cameraActive) {
        scanLoopRef.current = requestAnimationFrame(runScanner);
      }
    };

    if (cameraActive) {
      scanLoopRef.current = requestAnimationFrame(runScanner);
    }

    return () => {
      active = false;
      if (scanLoopRef.current) {
        cancelAnimationFrame(scanLoopRef.current);
      }
    };
  }, [cameraActive, findVoucherLive, stopCamera]);

  // Handle start camera with rear facingMode fallback
  const startCamera = async () => {
    setCameraError(null);
    setSearchError(null);
    soundEffects.playTick(1.2);

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('La API de cámara web no está disponible en este navegador o entorno.');
      }

      // Try environment rear camera first, fallback to general video: true if not present
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }

      mediaStreamRef.current = stream;
      setCameraActive(true);
    } catch (err: unknown) {
      console.warn('Camera access unavailable:', err);
      setCameraActive(true);
      setCameraError('Cámara física no accesible. Visor y botones de simulación activos para pruebas.');
    }
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      }
      if (scanLoopRef.current) {
        cancelAnimationFrame(scanLoopRef.current);
      }
    };
  }, []);

  // Handle manual code search (always checks Firebase directly first)
  const handleSearchManual = async () => {
    setSearchError(null);
    setRedemptionError(null);
    const code = manualCode.trim();
    if (!code || isSearchingCode) return;

    soundEffects.playTick(1.0);
    setIsSearchingCode(true);
    try {
      const found = await findVoucherLive(code);

      if (found) {
        if (found.status === 'redeemed') {
          soundEffects.playError();
          setSearchError(`El cupón "${found.code}" ya fue canjeado anteriormente.`);
          return;
        }
        soundEffects.playBeep();
        setSelectedVoucher(found);
        setManualCode('');
      } else {
        soundEffects.playError();
        setSearchError(
          `No se encontró ningún cupón activo con el código "${code}". Verifica el código escrito en la pantalla del cliente.`
        );
      }
    } finally {
      setIsSearchingCode(false);
    }
  };

  // Confirm redemption: ALWAYS fetches fresh balance from database at confirmation time
  const handleConfirmAndDeduct = async () => {
    if (!selectedVoucher || isConfirmingRedemption) return;

    setIsConfirmingRedemption(true);
    setRedemptionError(null);

    try {
      // 1. Check live voucher status in Firebase to prevent double-redemption
      const liveVoucher = await fetchCloudVoucher(selectedVoucher.code);
      if (liveVoucher && liveVoucher.status === 'redeemed') {
        soundEffects.playError();
        setRedemptionError(
          `Este cupón (${selectedVoucher.code}) ya fue canjeado previamente en caja.`
        );
        return;
      }

      // 2. Read the customer's actual up-to-date balance directly from Firebase (NO stale cache)
      const freshOwner = await resolveVoucherOwnerFresh(selectedVoucher);
      if (!freshOwner) {
        soundEffects.playError();
        setRedemptionError(
          `No se encontró la cuenta del cliente (${selectedVoucher.userName}) en la base de datos. Verifica la conexión con Firebase antes de confirmar.`
        );
        return;
      }

      setOwnerLiveAccount(freshOwner);
      const actualBalance = freshOwner.profile?.minutesBalance ?? 0;

      // 3. Validate against live DB balance and report exact available minutes if insufficient
      if (actualBalance < selectedVoucher.minutes) {
        soundEffects.playError();
        setRedemptionError(
          `Saldo insuficiente: ${freshOwner.displayName || freshOwner.username} (@${freshOwner.username}) solicitó canjear ${selectedVoucher.minutes} min, pero actualmente solo tiene ${actualBalance} minutos disponibles en su cuenta.`
        );
        return;
      }

      // 4. Valid: deduct from target user in Firebase & issue receipt
      await onConfirmRedemption(selectedVoucher, freshOwner);

      soundEffects.playSuccess();
      try {
        confetti({
          particleCount: 85,
          spread: 65,
          origin: { y: 0.6 },
          colors: ['#06b6d4', '#10b981'],
        });
      } catch {
        // Ignore
      }

      const remaining = Math.max(0, actualBalance - selectedVoucher.minutes);
      setSuccessReceipt({
        code: selectedVoucher.code,
        userName: freshOwner.displayName || selectedVoucher.userName,
        minutes: selectedVoucher.minutes,
        remaining,
      });

      setSelectedVoucher(null);
      setOwnerLiveAccount(null);
    } catch (err) {
      console.error('Error confirming redemption:', err);
      soundEffects.playError();
      setRedemptionError(
        'Ocurrió un error al consultar o actualizar la base de datos. Intenta de nuevo.'
      );
    } finally {
      setIsConfirmingRedemption(false);
    }
  };

  const handleCopyPosterUrl = () => {
    const url = 'https://sala-de-juegos-damihan.netlify.app/';
    navigator.clipboard?.writeText(url);
    setCopiedPosterUrl(true);
    soundEffects.playTick(1.1);
    setTimeout(() => setCopiedPosterUrl(false), 2000);
  };

  // Calculate global admin stats
  const currentMonthName = getCurrentMonthName();

  // "Minutos Canjeados en el Mes": Global sum of all redeemed minutes in the current calendar month
  const totalRedeemedThisMonth = transactions
    .filter((t) => t.type === 'redeem' && isCurrentCalendarMonth(t.timestamp))
    .reduce((acc, t) => acc + Math.abs(t.minutes), 0);

  // "Saldo Total de Clientes": Sum of unredeemed minutes across all users in the database
  const registeredAccountsList = allAccounts ? Object.values(allAccounts) : [];
  const totalCustomerBalance = registeredAccountsList.length > 0
    ? registeredAccountsList.reduce((sum, acc) => sum + (acc.profile?.minutesBalance || 0), 0)
    : user.minutesBalance;
  const totalUsersCount = registeredAccountsList.length > 0 ? registeredAccountsList.length : 1;

  const pendingVouchers = vouchers.filter((v) => v.status === 'pending');

  const combinedSurveyResponses = useMemo(() => {
    const map = new Map<string, MonthlyPassSurveyResponse>();
    registeredAccountsList.forEach((acc) => {
      if (acc.monthlyPassSurvey) {
        map.set(acc.username.toLowerCase(), acc.monthlyPassSurvey);
      }
    });
    if (monthlyPassSurveys) {
      Object.entries(monthlyPassSurveys).forEach(([key, resp]) => {
        if (resp) {
          map.set((resp.username || key).toLowerCase(), resp);
        }
      });
    }
    return Array.from(map.values()).sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
  }, [registeredAccountsList, monthlyPassSurveys]);

  // Filter and sort accounts for 'Cuentas y Clientes' view
  const sortedAccountsList = [...registeredAccountsList].sort(
    (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
  );
  const searchNorm = accountSearch.trim().toLowerCase();
  const searchDigits = accountSearch.replace(/\D/g, '');
  const searchNormalizedPhone = normalizePhone(accountSearch);
  const filteredAccountsList = sortedAccountsList.filter((acc) => {
    if (!searchNorm) return true;
    const fullName = (acc.displayName || acc.profile?.name || '').toLowerCase();
    const uname = (acc.username || '').toLowerCase();
    const phoneStr = (acc.phone || '').toLowerCase();
    const phoneDigits = (acc.phone || '').replace(/\D/g, '');
    const phoneNormalized = normalizePhone(acc.phone);
    return (
      fullName.includes(searchNorm) ||
      uname.includes(searchNorm) ||
      phoneStr.includes(searchNorm) ||
      (searchDigits.length > 0 && phoneDigits.includes(searchDigits)) ||
      (searchNormalizedPhone.length > 0 && phoneNormalized.includes(searchNormalizedPhone))
    );
  });

  const duplicateAnalysis = useMemo(
    () => analyzeDuplicateAccounts(allAccounts || {}),
    [allAccounts]
  );

  const handleRefreshAccountsClick = async () => {
    if (!onRefreshAccounts || refreshingAccounts) return;
    setRefreshingAccounts(true);
    soundEffects.playTick(1.1);
    try {
      await onRefreshAccounts();
    } finally {
      setTimeout(() => setRefreshingAccounts(false), 400);
    }
  };

  const handleOpenCleanupModal = async () => {
    soundEffects.playTick(1.1);
    setCleanupError(null);
    setIsCleanupModalOpen(true);
    if (onRefreshAccounts) {
      try {
        await onRefreshAccounts();
      } catch {
        // Ignore refresh error; modal will use latest available accounts
      }
    }
  };

  const handleExecuteDuplicateCleanup = async () => {
    if (isCleaningDuplicates) return;
    setIsCleaningDuplicates(true);
    setCleanupError(null);
    try {
      const result = await cleanupDuplicateAccounts();
      if (onRefreshAccounts) {
        await onRefreshAccounts();
      }
      setCleanupSummary(result);
      setIsCleanupModalOpen(false);
      if (result.deletedCount > 0) {
        soundEffects.playWin();
      } else {
        soundEffects.playTick(1.0);
      }
    } catch (err) {
      console.error('Error cleaning duplicate accounts:', err);
      soundEffects.playError();
      setCleanupError(
        'Ocurrió un error al eliminar las cuentas duplicadas de la base de datos. Intenta de nuevo.'
      );
    } finally {
      setIsCleaningDuplicates(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Admin Privacy Banner & Subtabs */}
      <div className="bg-[#0b101b] rounded-2xl p-4 border border-slate-800 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-extrabold text-white text-base">
                Terminal de Control · {STORE_NAME}
              </h3>
              <span className="text-[10px] font-mono font-bold bg-cyan-950/80 text-cyan-300 border border-cyan-800/80 px-2 py-0.5 rounded-full">
                ADMINISTRADOR
              </span>
              <span className="text-[10px] font-mono font-semibold text-slate-400 bg-slate-900 border border-slate-800 px-2 py-0.5 rounded-full">
                {APP_VERSION}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Panel privado para validar códigos de canje, consultar clientes y gestionar carteles del local.
            </p>
          </div>
        </div>

        {/* Tab Switcher (Primary exit is in top Navbar) */}
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800 self-start lg:self-auto">
          <button
            onClick={() => {
              soundEffects.playTick(1.0);
              setAdminTab('scanner');
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              adminTab === 'scanner'
                ? 'bg-gradient-to-r from-cyan-500 to-blue-600 text-slate-950 shadow-md'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Escáner y Caja</span>
          </button>

          <button
            onClick={() => {
              soundEffects.playTick(1.0);
              setAdminTab('poster');
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              adminTab === 'poster'
                ? 'bg-gradient-to-r from-emerald-500 to-teal-400 text-slate-950 shadow-md'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Cartel & QR del Local</span>
          </button>

          <button
            onClick={() => {
              soundEffects.playTick(1.0);
              setAdminTab('accounts');
              setSelectedAccountUsername(null);
              onRefreshAccounts?.();
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              adminTab === 'accounts'
                ? 'bg-gradient-to-r from-emerald-400 to-cyan-400 text-slate-950 shadow-md'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Cuentas y Clientes</span>
            <span
              className={`ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                adminTab === 'accounts'
                  ? 'bg-slate-950/20 text-slate-950'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              {registeredAccountsList.length}
            </span>
          </button>

          <button
            onClick={() => {
              soundEffects.playTick(1.0);
              setAdminTab('surveys');
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              adminTab === 'surveys'
                ? 'bg-gradient-to-r from-cyan-400 to-emerald-400 text-slate-950 shadow-md'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Resultados de Encuesta</span>
            <span
              className={`ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                adminTab === 'surveys'
                  ? 'bg-slate-950/20 text-slate-950'
                  : 'bg-slate-800 text-cyan-300'
              }`}
            >
              {combinedSurveyResponses.length}
            </span>
          </button>
        </div>
      </div>

      {adminTab === 'scanner' && (
        <>
          {/* Admin KPI Header Cards: Global Month and Global Balances */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-[#0b101b] rounded-2xl p-4 border border-slate-800 shadow-md">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400 font-medium">Minutos Canjeados en el Mes</span>
                <div className="w-8 h-8 rounded-lg bg-cyan-950/50 border border-cyan-800/40 flex items-center justify-center text-cyan-400">
                  <TrendingDown className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black text-white font-mono">{totalRedeemedThisMonth}</span>
                <span className="text-xs text-slate-400">minutos globales en {currentMonthName}</span>
              </div>
            </div>

            <div className="bg-[#0b101b] rounded-2xl p-4 border border-slate-800 shadow-md">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400 font-medium">Saldo Total de Clientes</span>
                <div className="w-8 h-8 rounded-lg bg-emerald-950/50 border border-emerald-800/40 flex items-center justify-center text-emerald-400">
                  <Users className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black text-emerald-400 font-mono">
                  {totalCustomerBalance}
                </span>
                <span className="text-xs text-slate-400">
                  minutos no canjeados ({totalUsersCount} {totalUsersCount === 1 ? 'cliente' : 'clientes'})
                </span>
              </div>
            </div>
          </div>

          {/* Main Scanner & Validation Workspace */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column: QR Scanner & Manual Input */}
            <div className="lg:col-span-7 space-y-4">
              {/* Scanner Box */}
              <div className="bg-[#0b101b] rounded-2xl p-5 border border-slate-800/80 shadow-xl relative overflow-hidden">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Camera className="w-4 h-4 text-cyan-400" />
                    <h3 className="font-bold text-white text-base">
                      Escáner de Códigos QR
                    </h3>
                  </div>
                  <button
                    onClick={cameraActive ? stopCamera : startCamera}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                      cameraActive
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30 hover:bg-rose-500/30'
                        : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950 shadow-md shadow-cyan-500/20 active:scale-95'
                    }`}
                  >
                    {cameraActive ? (
                      <>
                        <CameraOff className="w-3.5 h-3.5" />
                        <span>Desactivar Cámara</span>
                      </>
                    ) : (
                      <>
                        <Camera className="w-3.5 h-3.5" />
                        <span>Activar Cámara para Escanear QR</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Viewfinder Area - Always keep video mounted so stream attaches instantly */}
                <div
                  className={`relative w-full rounded-xl border overflow-hidden flex flex-col items-center justify-center transition-all ${
                    cameraActive
                      ? 'h-64 sm:h-72 bg-black border-cyan-500/50 shadow-inner'
                      : 'h-44 bg-slate-900/60 border-dashed border-slate-800'
                  }`}
                >
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
                      cameraActive ? 'opacity-90' : 'opacity-0 pointer-events-none'
                    }`}
                  />

                  {cameraActive ? (
                    <>
                      {/* HUD Overlay */}
                      <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                        <div className="w-48 h-48 border-2 border-dashed border-cyan-400/80 rounded-2xl relative shadow-[0_0_20px_rgba(6,182,212,0.3)]">
                          <div className="absolute -top-1.5 -left-1.5 w-5 h-5 border-t-4 border-l-4 border-emerald-400" />
                          <div className="absolute -top-1.5 -right-1.5 w-5 h-5 border-t-4 border-r-4 border-emerald-400" />
                          <div className="absolute -bottom-1.5 -left-1.5 w-5 h-5 border-b-4 border-l-4 border-emerald-400" />
                          <div className="absolute -bottom-1.5 -right-1.5 w-5 h-5 border-b-4 border-r-4 border-emerald-400" />
                          <div className="absolute left-2 right-2 h-0.5 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_12px_#10b981] animate-laser" />
                        </div>
                      </div>

                      <div className="absolute bottom-3 bg-slate-950/80 backdrop-blur-sm border border-slate-800 px-3 py-1 rounded-full text-[11px] text-cyan-300 font-mono z-10">
                        Apunta la cámara al código QR del cliente
                      </div>
                    </>
                  ) : (
                    <div className="flex flex-col items-center justify-center text-center p-4">
                      <QrCode className="w-10 h-10 text-slate-600 mb-2" />
                      <span className="text-xs font-semibold text-slate-300">
                        Cámara en reposo
                      </span>
                      <p className="text-[11px] text-slate-500 max-w-xs mt-1">
                        Pulsa "Activar Cámara para Escanear QR" o usa el campo de código manual inferior.
                      </p>
                    </div>
                  )}
                </div>

                {cameraError && (
                  <div className="mt-2 text-[11px] text-amber-400 bg-amber-950/30 border border-amber-800/40 p-2 rounded-lg">
                    {cameraError}
                  </div>
                )}

                </div>

              {/* Manual Input Field */}
              <div className="bg-[#0b101b] rounded-2xl p-5 border border-slate-800/80 shadow-xl">
                <h4 className="font-bold text-white text-sm mb-1">
                  Ingreso Manual de Código de Canje
                </h4>
                <p className="text-xs text-slate-400 mb-3">
                  Introduce el código del cliente (ej. <strong>SJD-64XS-5</strong>) o pega el texto escaneado.
                </p>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      type="text"
                      placeholder="Ej: SJD-64XS-5 o SJD-7821-X"
                      value={manualCode}
                      onChange={(e) => {
                        setManualCode(e.target.value);
                        setSearchError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSearchManual();
                      }}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-cyan-400 font-mono uppercase"
                    />
                  </div>

                  <button
                    onClick={handleSearchManual}
                    disabled={isSearchingCode}
                    className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 border border-slate-700 disabled:opacity-50"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>{isSearchingCode ? 'Buscando...' : 'Buscar'}</span>
                  </button>
                </div>

                {searchError && (
                  <div className="mt-2.5 flex items-center gap-1.5 text-xs text-rose-400 bg-rose-950/40 border border-rose-800/40 p-2 rounded-xl">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{searchError}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Confirmation Card / Scanner Detection */}
            <div className="lg:col-span-5">
              {selectedVoucher ? (
                /* Tarjeta de Confirmación de Canje */
                <div className="bg-[#0b101b] rounded-2xl p-6 border-2 border-emerald-500/60 shadow-2xl relative glow-emerald animate-in fade-in zoom-in-95 duration-200">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
                      <span className="text-xs font-bold text-emerald-400 tracking-wider uppercase font-mono">
                        Cupón Reconocido · Confirmación
                      </span>
                    </div>
                    <button
                      onClick={() => setSelectedVoucher(null)}
                      className="text-slate-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Data fields */}
                  <div className="mt-4 space-y-3.5">
                    {/* Nombre del cliente */}
                    <div className="bg-slate-900/90 rounded-xl p-3 border border-slate-800">
                      <span className="text-[10px] text-slate-400 uppercase font-semibold block">
                        Nombre del Cliente
                      </span>
                      <span className="text-base font-extrabold text-white">
                        {ownerLiveAccount?.displayName || selectedVoucher.userName}
                      </span>
                      <span className="text-[11px] text-slate-500 block font-mono">
                        {ownerLiveAccount
                          ? `@${ownerLiveAccount.username} · ID: ${ownerLiveAccount.id}`
                          : `ID: ${selectedVoucher.userId}`}
                      </span>
                    </div>

                    {/* Balance comparison (live from Firebase for this specific user) */}
                    {(() => {
                      const liveOwnerBalance = ownerLiveAccount?.profile?.minutesBalance;
                      return (
                        <>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="bg-slate-900/90 rounded-xl p-3 border border-slate-800">
                              <span className="text-[10px] text-slate-400 uppercase font-semibold block">
                                Saldo Actual en BD
                              </span>
                              <span className="text-xl font-black text-slate-200 font-mono">
                                {loadingOwnerBalance
                                  ? '...'
                                  : liveOwnerBalance !== undefined
                                  ? `${liveOwnerBalance}m`
                                  : 'N/D'}
                              </span>
                            </div>

                            <div className="bg-rose-950/30 rounded-xl p-3 border border-rose-900/40">
                              <span className="text-[10px] text-rose-300 uppercase font-semibold block">
                                Minutos a Canjear
                              </span>
                              <span className="text-xl font-black text-rose-400 font-mono">
                                -{selectedVoucher.minutes}m
                              </span>
                            </div>
                          </div>

                          {/* Projected new balance */}
                          <div className="bg-slate-900/60 rounded-xl p-3 border border-slate-800 flex items-center justify-between">
                            <span className="text-xs text-slate-400 font-medium">
                              Saldo Restante tras Canje:
                            </span>
                            <span
                              className={`font-mono font-black text-base ${
                                liveOwnerBalance !== undefined &&
                                liveOwnerBalance < selectedVoucher.minutes
                                  ? 'text-rose-400'
                                  : 'text-emerald-400'
                              }`}
                            >
                              {loadingOwnerBalance
                                ? 'Consultando...'
                                : liveOwnerBalance !== undefined
                                ? liveOwnerBalance < selectedVoucher.minutes
                                  ? `Insuficiente (tiene ${liveOwnerBalance} min)`
                                  : `${liveOwnerBalance - selectedVoucher.minutes} Minutos`
                                : 'Pendiente de validar'}
                            </span>
                          </div>
                        </>
                      );
                    })()}

                    {/* Ticket code */}
                    <div className="text-center py-1">
                      <span className="text-[10px] text-slate-400 font-mono">
                        CÓDIGO: <strong className="text-cyan-400">{selectedVoucher.code}</strong> · ESTADO:{' '}
                        <strong className="text-amber-400 uppercase">
                          {selectedVoucher.status}
                        </strong>
                      </span>
                    </div>

                    {redemptionError && (
                      <div className="flex items-start gap-2 text-xs text-rose-300 bg-rose-950/60 border border-rose-500/50 p-3 rounded-xl">
                        <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                        <span className="leading-relaxed">{redemptionError}</span>
                      </div>
                    )}
                  </div>

                  {/* Botón destacado: Confirmar y Descontar Minutos */}
                  <div className="mt-5 space-y-2">
                    <button
                      onClick={handleConfirmAndDeduct}
                      disabled={isConfirmingRedemption || loadingOwnerBalance}
                      className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-emerald-500 via-teal-400 to-cyan-500 text-slate-950 font-black text-sm tracking-wide shadow-lg shadow-emerald-500/25 hover:brightness-110 active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer glow-emerald disabled:opacity-50"
                    >
                      <CheckCircle className="w-5 h-5 text-slate-950" />
                      <span>
                        {isConfirmingRedemption
                          ? 'VERIFICANDO SALDO EN BD...'
                          : 'CONFIRMAR Y DESCONTAR MINUTOS'}
                      </span>
                    </button>

                    <button
                      onClick={() => setSelectedVoucher(null)}
                      className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Descartar / Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                /* Standby Card */
                <div className="bg-[#0b101b] rounded-2xl p-6 border border-slate-800/80 shadow-xl h-full flex flex-col items-center justify-center text-center min-h-[320px]">
                  <div className="w-16 h-16 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-600 mb-3">
                    <ShieldCheck className="w-8 h-8" />
                  </div>
                  <h4 className="font-bold text-white text-base">
                    Esperando Lectura de Cupón
                  </h4>
                  <p className="text-xs text-slate-400 max-w-xs mt-1">
                    Cuando el escáner detecte un código QR, introduzcas el código manual o pulses un cupón activo, aquí aparecerá la ficha del cliente para confirmar el canje en caja.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Success Receipt Modal */}
          {successReceipt && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
              <div className="bg-[#0b101b] border border-emerald-500/50 rounded-2xl p-6 max-w-sm w-full text-center shadow-2xl relative glow-emerald">
                <div className="w-14 h-14 rounded-full bg-emerald-500/20 border border-emerald-400 flex items-center justify-center mx-auto mb-3 text-emerald-400 shadow-lg shadow-emerald-500/30">
                  <Check className="w-7 h-7" />
                </div>

                <span className="text-xs font-bold text-emerald-400 uppercase tracking-widest font-mono">
                  ¡Canje Exitoso en Caja!
                </span>
                <h4 className="text-2xl font-black text-white mt-1">
                  -{successReceipt.minutes} Minutos
                </h4>
                <p className="text-xs text-slate-300 mt-2">
                  Se han descontado exitosamente de la cuenta de{' '}
                  <strong className="text-white">{successReceipt.userName}</strong>.
                </p>

                <div className="my-4 bg-slate-900/90 rounded-xl p-3 border border-slate-800 text-xs font-mono space-y-1 text-left">
                  <div className="flex justify-between text-slate-400">
                    <span>Cupón:</span>
                    <span className="text-cyan-400 font-bold">{successReceipt.code}</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Saldo Restante:</span>
                    <span className="text-emerald-400 font-bold">
                      {successReceipt.remaining} Minutos
                    </span>
                  </div>
                </div>

                <button
                  onClick={() => setSuccessReceipt(null)}
                  className="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs shadow-md hover:bg-emerald-400 active:scale-[0.98] transition-all cursor-pointer"
                >
                  Cerrar Comprobante
                </button>
              </div>
            </div>
          )}

          {/* Transaction History Section at Bottom */}
          <TransactionHistory transactions={transactions} isGlobal={true} />
        </>
      )}

      {adminTab === 'poster' && (
        /* Tab 2: Cartel Imprimible & Generador de QR para el Local */
        <div className="space-y-6">
          {/* Header Controls for Poster */}
          <div className="bg-[#0b101b] rounded-2xl p-5 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="font-extrabold text-white text-base md:text-lg flex items-center gap-2">
                <Printer className="w-5 h-5 text-emerald-400" />
                <span>Generador de Cartel Imprimible & QR del Local</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Imprime este cartel en formato A4/póster y pégalo en la recepción o paredes de {STORE_NAME} para que los clientes se registren y hagan su check-in diario.
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                onClick={() => window.print()}
                className="py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-2 shadow-lg shadow-emerald-500/20 active:scale-95 transition-all cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir Cartel (A4 / PDF)</span>
              </button>

              <button
                onClick={handleCopyPosterUrl}
                className="py-2.5 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer"
              >
                {copiedPosterUrl ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-400" />
                    <span>¡Copiado!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Copiar Enlace</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Dynamic Daily Store Code Information Banner */}
          <div className="bg-[#0b101b] rounded-2xl p-5 border border-slate-800 shadow-md">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider font-mono flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4" />
                  Código Diario Dinámico de Check-in
                </span>
                <p className="text-xs text-slate-400 mt-1">
                  Generado automáticamente cada día según el calendario del sistema (cambia a las 00:00 h).
                </p>
              </div>

              <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 px-4 py-2 rounded-xl">
                <Calendar className="w-4 h-4 text-slate-400" />
                <span className="font-mono font-black text-base text-cyan-300 tracking-wider">
                  {dailyStoreCode}
                </span>
              </div>
            </div>
          </div>

          {/* Printable Wall Poster (Strictly adhering to user requirements) */}
          <div className="flex justify-center my-6">
            <div
              id="cartel-imprimible"
              className="bg-gradient-to-b from-[#0a0f1d] to-[#040711] text-white border-4 border-emerald-500/80 rounded-3xl p-8 max-w-md w-full shadow-2xl relative overflow-hidden glow-neon-combo print:border-black print:text-black print:bg-white"
            >
              {/* Header: Label removed as requested */}
              <div className="text-center mb-6">
                <h1 className="text-2xl sm:text-3xl font-black text-white tracking-wider uppercase font-sans print:text-black">
                  SALA DE JUEGOS <span className="text-emerald-400 print:text-black">DAMIHAN</span>
                </h1>

                {/* Subtext strictly modified as requested */}
                <p className="text-xs text-slate-200 mt-2 max-w-xs mx-auto print:text-slate-800 font-medium">
                  ¡Acumula minutos gratis y juégalos en consolas PS4, Xbox y Simulador!
                </p>
              </div>

              {/* Central High-Contrast QR Code */}
              <div className="bg-white p-5 rounded-2xl shadow-2xl mx-auto w-64 h-64 flex items-center justify-center border-4 border-slate-900">
                {posterQrUrl ? (
                  <img
                    src={posterQrUrl}
                    alt="Código QR del Local"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="text-slate-900 font-mono text-xs">Cargando código QR...</div>
                )}
              </div>

              {/* Call to Action Under QR */}
              <div className="text-center mt-4">
                <span className="font-extrabold text-sm text-cyan-300 tracking-wide uppercase block print:text-black">
                  📸 ESCANEA CON LA CÁMARA DE TU MÓVIL
                </span>
                <span className="text-xs font-mono font-bold text-emerald-400 print:text-black block mt-1">
                  https://sala-de-juegos-damihan.netlify.app/
                </span>
                <span className="text-[11px] text-slate-400 print:text-slate-600 block mt-0.5">
                  No requiere instalar ninguna aplicación
                </span>
              </div>

              {/* Daily Code Highlight Banner */}
              <div className="my-5 p-3.5 rounded-2xl bg-slate-900/90 border border-emerald-500/50 text-center print:border-black print:bg-slate-100">
                <span className="text-[10px] text-emerald-400 uppercase font-mono font-bold block print:text-black">
                  CÓDIGO DE VISITA DIARIA HOY
                </span>
                <span className="font-mono font-black text-2xl text-white tracking-widest mt-1 block print:text-black">
                  {dailyStoreCode}
                </span>
                <span className="text-[10px] text-slate-400 block print:text-slate-600 mt-0.5">
                  Introduce este código en la sección de tareas para ganar +5 minutos hoy
                </span>
              </div>

              {/* 3 Simple Steps */}
              <div className="grid grid-cols-3 gap-2 text-center pt-3 border-t border-slate-800 print:border-slate-300 text-[10px]">
                <div className="p-2 bg-slate-900/50 rounded-xl border border-slate-800 print:border-none">
                  <span className="font-bold text-emerald-400 block mb-0.5 print:text-black">1. Escanea</span>
                  <span className="text-slate-300 print:text-slate-700">Abre tu billetera móvil</span>
                </div>
                <div className="p-2 bg-slate-900/50 rounded-xl border border-slate-800 print:border-none">
                  <span className="font-bold text-cyan-400 block mb-0.5 print:text-black">2. Gira</span>
                  <span className="text-slate-300 print:text-slate-700">Ruleta y check-in diario</span>
                </div>
                <div className="p-2 bg-slate-900/50 rounded-xl border border-slate-800 print:border-none">
                  <span className="font-bold text-amber-400 block mb-0.5 print:text-black">3. Juega</span>
                  <span className="text-slate-300 print:text-slate-700">Canjea minutos en caja</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {adminTab === 'accounts' && (() => {
        const selectedAccount = selectedAccountUsername
          ? sortedAccountsList.find((a) => a.username === selectedAccountUsername) || null
          : null;

        if (selectedAccount) {
          return (
            <AdminAccountDetail
              account={selectedAccount}
              onBack={() => setSelectedAccountUsername(null)}
              onAccountUpdated={(updatedAcc, newTx, previousUsername) => {
                if (previousUsername && previousUsername !== updatedAcc.username) {
                  setSelectedAccountUsername(updatedAcc.username);
                }
                onAdminAccountUpdated?.(updatedAcc, newTx, previousUsername);
              }}
              onAccountDeleted={(deletedUsername, deletedName) => {
                setSelectedAccountUsername(null);
                setDeletedAccountNotice({
                  username: deletedUsername,
                  name: deletedName,
                });
                onAdminAccountDeleted?.(deletedUsername);
              }}
              onRefreshAccounts={onRefreshAccounts}
            />
          );
        }

        return (
        /* Tab 3: Cuentas y Clientes (Dedicated View) */
        <div className="space-y-5 animate-in fade-in duration-200">
          {/* Header & Search Bar */}
          <div className="bg-[#0b101b] rounded-2xl p-5 border border-slate-800 shadow-lg space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-extrabold text-white text-base md:text-lg flex items-center gap-2">
                  <Users className="w-5 h-5 text-emerald-400" />
                  <span>Cuentas y Clientes Registrados</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Mostrando <strong className="text-white">{filteredAccountsList.length}</strong> de{' '}
                  <strong className="text-emerald-400">{sortedAccountsList.length}</strong> cuentas en Firebase.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenCleanupModal}
                  className={`py-2 px-3 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer border ${
                    duplicateAnalysis.totalDuplicatesToDelete > 0
                      ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/50 text-amber-300 shadow-sm'
                      : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Limpiar Duplicados</span>
                  {duplicateAnalysis.totalDuplicatesToDelete > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-mono text-[10px] font-black leading-none">
                      {duplicateAnalysis.totalDuplicatesToDelete}
                    </span>
                  )}
                </button>

                {onRefreshAccounts && (
                  <button
                    type="button"
                    onClick={handleRefreshAccountsClick}
                    className="py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-cyan-400 ${refreshingAccounts ? 'animate-spin' : ''}`}
                    />
                    <span>Actualizar</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    soundEffects.playTick(1.0);
                    setAdminTab('scanner');
                  }}
                  className="py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-cyan-300 font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Volver a Caja</span>
                </button>
              </div>
            </div>

            {/* Instant Search Bar */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={accountSearch}
                onChange={(e) => setAccountSearch(e.target.value)}
                placeholder="Buscar al instante por nombre, nombre de usuario o teléfono..."
                className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-10 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400 transition-colors"
              />
              {accountSearch && (
                <button
                  type="button"
                  onClick={() => setAccountSearch('')}
                  title="Limpiar búsqueda"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Account Deleted Confirmation Banner */}
          {deletedAccountNotice && (
            <div className="rounded-2xl p-4 border border-emerald-500/50 bg-emerald-950/40 shadow-lg animate-in fade-in duration-200">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border bg-emerald-500/20 border-emerald-500/40 text-emerald-400">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div className="text-xs space-y-0.5">
                    <h4 className="font-extrabold text-white text-sm">
                      Cuenta eliminada permanentemente
                    </h4>
                    <p className="text-slate-300">
                      Se borró el registro de{' '}
                      <strong className="text-white">{deletedAccountNotice.name}</strong> (
                      <span className="font-mono text-rose-300">@{deletedAccountNotice.username}</span>)
                      de la base de datos.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDeletedAccountNotice(null)}
                  title="Cerrar aviso"
                  className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Cleanup Summary Banner */}
          {cleanupSummary && (
            <div
              className={`rounded-2xl p-4 sm:p-5 border shadow-lg animate-in fade-in duration-200 ${
                cleanupSummary.deletedCount > 0
                  ? 'bg-emerald-950/40 border-emerald-500/50'
                  : 'bg-slate-900/90 border-slate-700'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                      cleanupSummary.deletedCount > 0
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                        : 'bg-slate-800 border-slate-700 text-cyan-400'
                    }`}
                  >
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div className="space-y-1.5 text-xs">
                    <h4 className="font-extrabold text-white text-sm">
                      {cleanupSummary.deletedCount > 0
                        ? `Limpieza completada: se ${
                            cleanupSummary.deletedCount === 1 ? 'eliminó 1 cuenta duplicada' : `eliminaron ${cleanupSummary.deletedCount} cuentas duplicadas`
                          }`
                        : 'Base de datos limpia: no se eliminaron cuentas duplicadas'}
                    </h4>
                    <p className="text-slate-300">
                      Se revisaron <strong className="text-white">{cleanupSummary.totalScanned}</strong> cuentas registradas.{' '}
                      {cleanupSummary.deletedCount > 0
                        ? `Se ${
                            cleanupSummary.groupsCleaned === 1 ? 'conservó 1 cuenta original' : `conservaron ${cleanupSummary.groupsCleaned} cuentas originales`
                          } y se depuraron las copias repetidas.`
                        : 'No se encontraron cuentas con teléfono o contraseña repetidos.'}
                    </p>

                    {cleanupSummary.details.length > 0 && (
                      <div className="pt-2 space-y-1.5">
                        {cleanupSummary.details.map((item) => (
                          <div
                            key={item.keptUsername}
                            className="bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2 text-[11px] flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                          >
                            <span>
                              Conservada:{' '}
                              <strong className="text-emerald-400 font-mono">
                                @{item.keptUsername}
                              </strong>{' '}
                              <span className="text-slate-400">({item.keptName})</span>
                            </span>
                            <span className="text-rose-300 font-mono">
                              Eliminadas: {item.deletedUsernames.map((u) => `@${u}`).join(', ')}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {cleanupSummary.errorCount > 0 && (
                      <p className="text-rose-300 font-semibold">
                        Nota: {cleanupSummary.errorCount} cuentas no pudieron eliminarse por error de red.
                      </p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setCleanupSummary(null)}
                  title="Cerrar resumen"
                  className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Registered Accounts Cards Grid */}
          {filteredAccountsList.length === 0 ? (
            <div className="bg-[#0b101b] rounded-2xl p-10 border border-slate-800 text-center">
              <Users className="w-10 h-10 text-slate-600 mx-auto mb-3" />
              <h4 className="text-sm font-bold text-white">
                {sortedAccountsList.length === 0
                  ? 'Aún no hay cuentas registradas'
                  : 'No se encontraron clientes con esa búsqueda'}
              </h4>
              <p className="text-xs text-slate-400 mt-1">
                {sortedAccountsList.length === 0
                  ? 'Las cuentas aparecerán aquí automáticamente en cuanto los clientes se registren.'
                  : 'Prueba buscando otro nombre, usuario o número de teléfono.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredAccountsList.map((acc) => {
                const fullName = acc.displayName || acc.profile?.name || acc.username;
                const currentMinutes = acc.profile?.minutesBalance || 0;
                const totalHistorical = acc.profile?.totalEarnedAllTime || 0;
                const phoneRaw = acc.phone?.trim() || '';
                const validVe10 = extractValidVe10Digits(phoneRaw);
                const waPhoneDigits = validVe10 ? `58${validVe10}` : normalizePhone(phoneRaw);
                const displayPhone = validVe10 ? `+58 ${validVe10}` : phoneRaw;
                const isPasswordHidden = !!hiddenPasswords[acc.username];
                const hasPlainPassword = !!acc.password;
                const isCopied = copiedAccountKey === acc.username;

                return (
                  <div
                    key={acc.username}
                    onClick={() => {
                      soundEffects.playTick(1.05);
                      setDeletedAccountNotice(null);
                      setSelectedAccountUsername(acc.username);
                    }}
                    className="bg-[#0b101b] rounded-2xl p-4 sm:p-5 border border-slate-800 hover:border-emerald-500/60 hover:bg-[#0e1525] transition-all shadow-md flex flex-col justify-between gap-4 cursor-pointer group"
                  >
                    {/* Card Header: Name, Username & Unredeemed Minutes */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500/20 to-cyan-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                          <User className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-extrabold text-white text-sm sm:text-base truncate group-hover:text-emerald-300 transition-colors">
                            {fullName}
                          </h4>
                          <span className="text-xs font-mono text-cyan-400 block truncate">
                            @{acc.username}
                          </span>
                        </div>
                      </div>

                      {/* Unredeemed Balance Badge */}
                      <div className="text-right shrink-0 bg-emerald-950/50 border border-emerald-500/40 rounded-xl px-3 py-1.5">
                        <span className="text-base sm:text-lg font-black font-mono text-emerald-400 leading-none block">
                          {currentMinutes} min
                        </span>
                        <span className="text-[10px] text-emerald-300/80 font-medium block mt-0.5">
                          Sin canjear
                        </span>
                      </div>
                    </div>

                    {/* Account Details Grid */}
                    <div className="space-y-2.5 bg-slate-950/70 rounded-xl p-3 border border-slate-800/80 text-xs">
                      {/* Password Row */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <KeyRound className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span className="text-slate-400 shrink-0">Contraseña:</span>
                          {hasPlainPassword ? (
                            <span className="font-mono font-bold text-white truncate select-all">
                              {isPasswordHidden ? '••••••••' : acc.password}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-500 italic truncate">
                              Pendiente de próximo login
                            </span>
                          )}
                        </div>

                        {hasPlainPassword && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setHiddenPasswords((prev) => ({
                                  ...prev,
                                  [acc.username]: !prev[acc.username],
                                }));
                              }}
                              title={isPasswordHidden ? 'Mostrar contraseña' : 'Ocultar contraseña'}
                              className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 transition-colors cursor-pointer"
                            >
                              {isPasswordHidden ? (
                                <Eye className="w-3.5 h-3.5" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5" />
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!acc.password) return;
                                navigator.clipboard?.writeText(acc.password);
                                soundEffects.playTick(1.1);
                                setCopiedAccountKey(acc.username);
                                setTimeout(() => setCopiedAccountKey(null), 1800);
                              }}
                              title="Copiar contraseña"
                              className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-emerald-400 border border-slate-800 transition-colors cursor-pointer"
                            >
                              {isCopied ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Phone & WhatsApp Row */}
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
                        <div className="flex items-center gap-2 min-w-0">
                          <Phone className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                          <span className="text-slate-400 shrink-0">Teléfono:</span>
                          {phoneRaw ? (
                            <span className="font-mono font-semibold text-slate-200 truncate select-all">
                              {displayPhone}
                            </span>
                          ) : (
                            <span className="text-slate-500 italic">Sin teléfono</span>
                          )}
                        </div>

                        {waPhoneDigits.length >= 10 && (
                          <a
                            href={`https://wa.me/${waPhoneDigits}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => {
                              e.stopPropagation();
                              soundEffects.playTick(1.1);
                            }}
                            title={`Abrir chat directo en WhatsApp (+${waPhoneDigits})`}
                            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[11px] transition-colors shadow-sm"
                          >
                            <MessageCircle className="w-3 h-3" />
                            <span>WhatsApp</span>
                          </a>
                        )}
                      </div>

                      {/* Historical Total & Account Footer */}
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/70 text-[11px]">
                        <div className="flex items-center gap-1.5 text-slate-400">
                          <Trophy className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span>Total histórico:</span>
                          <strong className="font-mono text-white">{totalHistorical} min</strong>
                        </div>
                        <div className="flex items-center gap-2">
                          {acc.createdAt && (
                            <span className="text-slate-500 font-mono text-[10px]">
                              {new Date(acc.createdAt).toLocaleDateString('es-ES')}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-cyan-400 group-hover:text-emerald-300 transition-colors">
                            <span>Gestionar</span>
                            <ChevronRight className="w-3 h-3" />
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Duplicate Cleanup Confirmation Modal */}
          {isCleanupModalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
              <div className="bg-[#0b101b] border border-amber-500/40 rounded-3xl p-5 sm:p-6 max-w-xl w-full shadow-2xl relative max-h-[90vh] flex flex-col">
                <button
                  type="button"
                  onClick={() => !isCleaningDuplicates && setIsCleanupModalOpen(false)}
                  disabled={isCleaningDuplicates}
                  className="absolute top-4 right-4 w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-slate-400 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                >
                  <X className="w-4 h-4" />
                </button>

                <div className="flex items-center gap-3 mb-4 pr-8">
                  <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
                    <ShieldAlert className="w-6 h-6" />
                  </div>
                  <div>
                    <h4 className="text-base sm:text-lg font-black text-white">
                      Limpiar Cuentas Duplicadas
                    </h4>
                    <p className="text-xs text-slate-400">
                      Revisión de teléfonos normalizados y contraseñas repetidas entre {duplicateAnalysis.totalAccounts} cuentas.
                    </p>
                  </div>
                </div>

                {duplicateAnalysis.totalDuplicatesToDelete === 0 ? (
                  <div className="bg-emerald-950/30 border border-emerald-500/40 rounded-2xl p-5 text-center space-y-2 my-2">
                    <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
                    <h5 className="font-bold text-white text-sm">
                      No se detectaron cuentas duplicadas
                    </h5>
                    <p className="text-xs text-slate-300">
                      Todas las {duplicateAnalysis.totalAccounts} cuentas registradas tienen teléfonos y contraseñas únicas.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="bg-amber-950/40 border border-amber-500/40 rounded-xl p-3 text-xs text-amber-200 mb-3">
                      Se encontraron{' '}
                      <strong className="text-white">
                        {duplicateAnalysis.totalDuplicatesToDelete}{' '}
                        {duplicateAnalysis.totalDuplicatesToDelete === 1
                          ? 'cuenta duplicada'
                          : 'cuentas duplicadas'}
                      </strong>{' '}
                      en{' '}
                      <strong className="text-white">
                        {duplicateAnalysis.groups.length}{' '}
                        {duplicateAnalysis.groups.length === 1 ? 'grupo' : 'grupos'}
                      </strong>
                      . Se conservará únicamente la primera cuenta creada (o la de mayor saldo en caso de empate) y se eliminarán las demás permanentemente.
                    </div>

                    <div className="overflow-y-auto space-y-3 pr-1 max-h-[46vh]">
                      {duplicateAnalysis.groups.map((group) => {
                        const keptName =
                          group.kept.displayName || group.kept.profile?.name || group.kept.username;
                        const keptMinutes = group.kept.profile?.minutesBalance || 0;
                        const keptDate = group.kept.createdAt
                          ? new Date(group.kept.createdAt).toLocaleString('es-ES')
                          : 'Sin fecha';

                        return (
                          <div
                            key={group.id}
                            className="bg-slate-950/80 border border-slate-800 rounded-2xl p-3.5 space-y-2.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {group.reasons.includes('phone') && (
                                  <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 font-bold text-[10px]">
                                    Mismo teléfono{group.matchedPhones[0] ? `: ${group.matchedPhones[0]}` : ''}
                                  </span>
                                )}
                                {group.reasons.includes('password') && (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 font-bold text-[10px]">
                                    Misma contraseña
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="bg-emerald-950/30 border border-emerald-500/40 rounded-xl p-2.5 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <span className="text-[10px] font-bold text-emerald-400 uppercase block">
                                  Se conserva (1.ª cuenta)
                                </span>
                                <span className="font-bold text-white truncate block">
                                  {keptName}{' '}
                                  <span className="font-mono text-cyan-400">@{group.kept.username}</span>
                                </span>
                                <span className="text-[10px] text-slate-400">{keptDate}</span>
                              </div>
                              <span className="font-mono font-bold text-emerald-400 shrink-0">
                                {keptMinutes} min
                              </span>
                            </div>

                            <div className="space-y-1.5">
                              {group.duplicates.map((dup) => {
                                const dupName = dup.displayName || dup.profile?.name || dup.username;
                                const dupMinutes = dup.profile?.minutesBalance || 0;
                                const dupDate = dup.createdAt
                                  ? new Date(dup.createdAt).toLocaleString('es-ES')
                                  : 'Sin fecha';

                                return (
                                  <div
                                    key={dup.username}
                                    className="bg-rose-950/30 border border-rose-500/40 rounded-xl p-2.5 flex items-center justify-between gap-2"
                                  >
                                    <div className="min-w-0">
                                      <span className="text-[10px] font-bold text-rose-400 uppercase block">
                                        Se eliminará (duplicada)
                                      </span>
                                      <span className="font-semibold text-rose-100 truncate block">
                                        {dupName}{' '}
                                        <span className="font-mono text-rose-300">@{dup.username}</span>
                                      </span>
                                      <span className="text-[10px] text-slate-400">{dupDate}</span>
                                    </div>
                                    <span className="font-mono text-rose-300 shrink-0">
                                      {dupMinutes} min
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}

                {cleanupError && (
                  <div className="mt-3 flex items-start gap-2 text-xs text-rose-300 bg-rose-950/60 border border-rose-500/50 p-3 rounded-xl">
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{cleanupError}</span>
                  </div>
                )}

                <div className="mt-5 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsCleanupModalOpen(false)}
                    disabled={isCleaningDuplicates}
                    className="py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    {duplicateAnalysis.totalDuplicatesToDelete === 0 ? 'Cerrar' : 'Cancelar'}
                  </button>

                  {duplicateAnalysis.totalDuplicatesToDelete > 0 && (
                    <button
                      type="button"
                      onClick={handleExecuteDuplicateCleanup}
                      disabled={isCleaningDuplicates}
                      className="py-2.5 px-4 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 hover:brightness-110 text-slate-950 font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-rose-500/20 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>
                        {isCleaningDuplicates
                          ? 'ELIMINANDO DUPLICADOS...'
                          : `CONFIRMAR Y ELIMINAR (${duplicateAnalysis.totalDuplicatesToDelete})`}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
        );
      })()}

      {adminTab === 'surveys' && (
        <AdminSurveyResults
          responses={combinedSurveyResponses}
          onDeleteResponse={async (username) => {
            if (onDeleteSurveyResponse) {
              return onDeleteSurveyResponse(username);
            }
            return false;
          }}
          onBackToScanner={() => setAdminTab('scanner')}
        />
      )}
    </div>
  );
};
