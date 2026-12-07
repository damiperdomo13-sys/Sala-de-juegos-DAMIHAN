import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import confetti from 'canvas-confetti';
import {
  UserProfile,
  RewardTask,
  RedeemVoucher,
  Transaction,
  UserAccount,
  MonthlyPassSurveyResponse,
} from './types';
import {
  loadStoredUser,
  saveStoredUser,
  loadStoredTasks,
  saveStoredTasks,
  loadStoredTransactions,
  saveStoredTransactions,
  loadStoredVouchers,
  saveStoredVouchers,
  loadLastSpinTimestamp,
  saveLastSpinTimestamp,
  loadLastSpinDate,
  saveLastSpinDate,
  getTodayDateString,
  loadLastCheckinTimestamp,
  saveLastCheckinTimestamp,
  calculateUserLevel,
  getDynamicDailyStoreCode,
  getCalendarDayDifference,
  evaluateUserStreak,
  DEFAULT_USER,
  INITIAL_TASKS,
  STORE_NAME,
} from './utils/storage';
import { soundEffects } from './utils/audio';
import {
  getActiveFirebaseConfig,
  subscribeToCloudState,
  syncStateToCloud,
  RemoteStoreState,
  fetchCloudStateOnce,
  syncVoucherToCloud,
  subscribeToCloudVouchers,
  confirmCloudVoucher,
  recordGlobalTransaction,
  subscribeToGlobalTransactions,
  getStoredGlobalTransactions,
  fetchMonthlyPassSurveyFromCloud,
  saveMonthlyPassSurveyToCloud,
  subscribeToMonthlyPassSurveys,
  getLocalMonthlyPassSurveys,
  deleteMonthlyPassSurveyFromCloud,
} from './utils/firebase';
import {
  getActiveSessionUsername,
  logoutCustomer,
  fetchUserAccount,
  saveAccountToCloud,
  subscribeToCustomerCloud,
  creditReferralBonus,
  subscribeToAllAccounts,
  getLocalAccounts,
  fetchAllAccounts,
  resolveVoucherOwnerFresh,
  extractValidVe10Digits,
} from './utils/auth';
import { Navbar } from './components/Navbar';
import { ClientView } from './components/ClientView';
import { AdminView } from './components/AdminView';
import { AuthModal } from './components/AuthModal';
import { AdminPinModal } from './components/AdminPinModal';
import { PhoneUpdateModal } from './components/PhoneUpdateModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { RulesAndHelpView } from './components/RulesAndHelpView';
import { APP_VERSION } from './version';
import { Zap, X, ShieldAlert } from 'lucide-react';

export default function App() {
  const [currentView, setCurrentView] = useState<'client' | 'admin'>('client');
  const [isRulesViewOpen, setIsRulesViewOpen] = useState<boolean>(false);
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState<boolean>(false);
  const [isAdminPinModalOpen, setIsAdminPinModalOpen] = useState<boolean>(false);

  // Authentication State
  const [currentUserAccount, setCurrentUserAccount] = useState<UserAccount | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [needsPhoneUpdate, setNeedsPhoneUpdate] = useState<boolean>(false);

  // Application User Data (Starts with clean defaults or loaded user)
  const [user, setUser] = useState<UserProfile>(loadStoredUser);
  const [tasks, setTasks] = useState<RewardTask[]>(loadStoredTasks);
  const [transactions, setTransactions] = useState<Transaction[]>(loadStoredTransactions);
  const [vouchers, setVouchers] = useState<RedeemVoucher[]>(loadStoredVouchers);
  const [lastSpinTimestamp, setLastSpinTimestamp] = useState<number>(loadLastSpinTimestamp);
  const [lastSpinDate, setLastSpinDate] = useState<string>(loadLastSpinDate);
  const [lastCheckinTimestamp, setLastCheckinTimestamp] = useState<number>(loadLastCheckinTimestamp);

  // Global Accounts & Transactions for Admin & Consolidated Metrics
  const [allAccounts, setAllAccounts] = useState<Record<string, UserAccount>>(getLocalAccounts);
  const [globalTransactions, setGlobalTransactions] = useState<Transaction[]>(getStoredGlobalTransactions);
  const [monthlyPassSurveys, setMonthlyPassSurveys] = useState<
    Record<string, MonthlyPassSurveyResponse>
  >(getLocalMonthlyPassSurveys);

  // Cloud Notification Toast
  const [cloudToast, setCloudToast] = useState<{
    message: string;
    type: 'success' | 'info';
  } | null>(null);

  // Dynamic daily store code based on calendar date (updates automatically every day at 00:00)
  const [dailyStoreCode] = useState<string>(() => getDynamicDailyStoreCode(new Date()));
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [isSyncingBalance, setIsSyncingBalance] = useState<boolean>(false);
  const pendingSyncPromiseRef = useRef<Promise<void> | null>(null);

  // Ref to hold current state snapshot for cloud sync
  const stateRef = useRef({
    user,
    tasks,
    transactions,
    vouchers,
    lastSpinTimestamp,
    lastSpinDate,
    lastCheckinTimestamp,
    currentUserAccount,
  });

  useEffect(() => {
    stateRef.current = {
      user,
      tasks,
      transactions,
      vouchers,
      lastSpinTimestamp,
      lastSpinDate,
      lastCheckinTimestamp,
      currentUserAccount,
    };
  }, [user, tasks, transactions, vouchers, lastSpinTimestamp, lastSpinDate, lastCheckinTimestamp, currentUserAccount]);

  // Load existing user session or prompt AuthModal on startup
  useEffect(() => {
    const savedUsername = getActiveSessionUsername();
    if (savedUsername) {
      fetchUserAccount(savedUsername).then((account) => {
        if (account && account.profile) {
          applyUserAccount(account);
        } else {
          setIsAuthModalOpen(true);
        }
      });
    } else {
      // No active session: show clean Login/Register modal for clients
      setIsAuthModalOpen(true);
    }

    // Check if URL attempted direct access to ?view=admin
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('view') === 'admin') {
        // Intercept: prompt PIN instead of showing admin directly
        setIsAdminPinModalOpen(true);
      }
    }
  }, []);

  // Subscribe to real-time changes of the logged-in customer's account in Firebase
  useEffect(() => {
    if (!currentUserAccount) return;

    const unsubscribe = subscribeToCustomerCloud(currentUserAccount.username, (updatedAccount) => {
      if (updatedAccount && updatedAccount.profile) {
        const prevBal = stateRef.current.user.minutesBalance;
        const newBal = updatedAccount.profile.minutesBalance;

        if (prevBal !== newBal && newBal < prevBal) {
          const diff = prevBal - newBal;
          setCloudToast({
            message: `¡Canje confirmado en caja! Se descontaron ${diff} min. Saldo actual: ${newBal}m`,
            type: 'success',
          });
          soundEffects.playWin();
        }

        applyUserAccount(updatedAccount, false);
      }
    });

    return () => unsubscribe();
  }, [currentUserAccount?.username]);

  // Subscribe to global vouchers in Firebase
  useEffect(() => {
    const unsubscribeVouchers = subscribeToCloudVouchers((cloudVouchers) => {
      if (cloudVouchers && cloudVouchers.length > 0) {
        setVouchers(cloudVouchers);
        saveStoredVouchers(cloudVouchers);
      }
    });

    return () => unsubscribeVouchers();
  }, []);

  // Subscribe to all customer accounts in Firebase
  useEffect(() => {
    const unsubscribeAllAccounts = subscribeToAllAccounts((accountsMap) => {
      if (accountsMap && Object.keys(accountsMap).length > 0) {
        setAllAccounts(accountsMap);
      }
    });

    return () => unsubscribeAllAccounts();
  }, []);

  // Subscribe to central global transactions in Firebase
  useEffect(() => {
    const unsubscribeGlobalTxs = subscribeToGlobalTransactions((cloudTxs) => {
      if (cloudTxs && cloudTxs.length > 0) {
        setGlobalTransactions(cloudTxs);
      }
    });

    return () => unsubscribeGlobalTxs();
  }, []);

  // Subscribe to Monthly Pass survey responses in Firebase
  useEffect(() => {
    const unsubscribeSurveys = subscribeToMonthlyPassSurveys((surveysMap) => {
      setMonthlyPassSurveys(surveysMap || {});
    });

    return () => unsubscribeSurveys();
  }, []);

  // Consolidate global transactions from: central collection, each registered user account, and active session
  const mergedGlobalTransactions = useMemo(() => {
    const map = new Map<string, Transaction>();

    // 1. Central global transactions
    globalTransactions.forEach((tx) => {
      if (tx && tx.id) map.set(tx.id, tx);
    });

    // 2. All user accounts transactions
    Object.values(allAccounts).forEach((acc) => {
      if (acc && acc.transactions) {
        acc.transactions.forEach((tx) => {
          if (tx && tx.id) {
            const existing = map.get(tx.id);
            map.set(tx.id, {
              ...tx,
              username: tx.username || existing?.username || acc.username,
              userName: tx.userName || existing?.userName || acc.displayName || acc.username,
            });
          }
        });
      }
    });

    // 3. Current active session transactions
    transactions.forEach((tx) => {
      if (tx && tx.id) {
        const existing = map.get(tx.id);
        map.set(tx.id, {
          ...tx,
          username: tx.username || existing?.username || currentUserAccount?.username || user.name,
          userName: tx.userName || existing?.userName || currentUserAccount?.displayName || user.name,
        });
      }
    });

    const list = Array.from(map.values());
    list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    return list;
  }, [globalTransactions, allAccounts, transactions, currentUserAccount?.username, currentUserAccount?.displayName, user.name]);

  // Helper to apply user account data to local state
  const applyUserAccount = (account: UserAccount, persistSession = true) => {
    const validVe10 = extractValidVe10Digits(account.phone);
    let finalAccount = account;

    if (validVe10) {
      const canonicalPhone = `58${validVe10}`;
      if (account.phone !== canonicalPhone) {
        finalAccount = { ...account, phone: canonicalPhone };
        // Silently normalize legacy valid 10-digit phone (with 0 or 58 prefix) in DB without blocking user
        saveAccountToCloud(finalAccount).catch((err) => {
          console.warn('Silent phone normalization warning:', err);
        });
      }
      setNeedsPhoneUpdate(false);
    } else {
      setNeedsPhoneUpdate(true);
    }

    setCurrentUserAccount(finalAccount);

    const checkinTs = finalAccount.lastCheckinTimestamp || 0;
    const evaluatedUser = evaluateUserStreak(finalAccount.profile, checkinTs);

    const cleanedTasks = (finalAccount.tasks || INITIAL_TASKS).filter(
      (t) => !['task-1', 'task-2', 'task-3', 'task-5'].includes(t.id)
    );
    setUser(evaluatedUser);
    setTasks(cleanedTasks);
    setTransactions(finalAccount.transactions || []);
    setLastSpinTimestamp(finalAccount.lastSpinTimestamp || 0);
    setLastSpinDate(finalAccount.lastSpinDate || '');
    setLastCheckinTimestamp(checkinTs);

    saveStoredUser(evaluatedUser);
    saveStoredTasks(cleanedTasks);
    if (finalAccount.transactions) saveStoredTransactions(finalAccount.transactions);
    if (finalAccount.lastSpinTimestamp !== undefined) saveLastSpinTimestamp(finalAccount.lastSpinTimestamp);
    if (finalAccount.lastSpinDate !== undefined) saveLastSpinDate(finalAccount.lastSpinDate);
    if (finalAccount.lastCheckinTimestamp !== undefined) saveLastCheckinTimestamp(finalAccount.lastCheckinTimestamp);

    if (persistSession) {
      setIsAuthModalOpen(false);
    }
  };

  // Helper to sync latest customer state to Firebase & LocalStorage
  const syncAccountChanges = useCallback(
    async (overrides: {
      profile?: UserProfile;
      tasks?: RewardTask[];
      transactions?: Transaction[];
      lastSpinTimestamp?: number;
      lastSpinDate?: string;
      lastCheckinTimestamp?: number;
      referralBonusAwarded?: boolean;
      phone?: string;
      monthlyPassSurvey?: MonthlyPassSurveyResponse;
    }) => {
      const cur = stateRef.current;
      const updatedProfile = overrides.profile || cur.user;
      const updatedTasks = overrides.tasks || cur.tasks;
      const updatedTxs = overrides.transactions || cur.transactions;
      const updatedSpinTs =
        overrides.lastSpinTimestamp !== undefined
          ? overrides.lastSpinTimestamp
          : cur.lastSpinTimestamp;
      const updatedSpinDate =
        overrides.lastSpinDate !== undefined ? overrides.lastSpinDate : cur.lastSpinDate;
      const updatedCheckinTs =
        overrides.lastCheckinTimestamp !== undefined
          ? overrides.lastCheckinTimestamp
          : cur.lastCheckinTimestamp;

      // Update local storage
      saveStoredUser(updatedProfile);
      saveStoredTasks(updatedTasks);
      saveStoredTransactions(updatedTxs);
      saveLastSpinTimestamp(updatedSpinTs);
      saveLastSpinDate(updatedSpinDate);
      saveLastCheckinTimestamp(updatedCheckinTs);

      // Synchronize ref immediately so consecutive saves or voucher generation always see latest balance
      stateRef.current = {
        ...stateRef.current,
        user: updatedProfile,
        tasks: updatedTasks,
        transactions: updatedTxs,
        lastSpinTimestamp: updatedSpinTs,
        lastSpinDate: updatedSpinDate,
        lastCheckinTimestamp: updatedCheckinTs,
      };

      const withSafeTimeout = <T,>(p: Promise<T>, ms = 6000): Promise<T | null> =>
        Promise.race([
          p,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
        ]);

      const performCloudSave = async () => {
        setIsSyncingBalance(true);
        try {
          // If user is authenticated, persist immediately to their individual Firebase document
          if (cur.currentUserAccount) {
            const updatedAccount: UserAccount = {
              ...cur.currentUserAccount,
              profile: updatedProfile,
              tasks: updatedTasks,
              transactions: updatedTxs,
              lastSpinTimestamp: updatedSpinTs,
              lastSpinDate: updatedSpinDate,
              lastCheckinTimestamp: updatedCheckinTs,
              ...(overrides.referralBonusAwarded !== undefined
                ? { referralBonusAwarded: overrides.referralBonusAwarded }
                : {}),
              ...(overrides.phone ? { phone: overrides.phone } : {}),
              ...(overrides.monthlyPassSurvey
                ? { monthlyPassSurvey: overrides.monthlyPassSurvey }
                : {}),
            };
            stateRef.current.currentUserAccount = updatedAccount;
            setCurrentUserAccount(updatedAccount);
            setAllAccounts((prev) => ({
              ...prev,
              [updatedAccount.username]: updatedAccount,
            }));
            await withSafeTimeout(saveAccountToCloud(updatedAccount));
          }

          // Also sync to general cloud state
          await withSafeTimeout(
            syncStateToCloud({
              user: updatedProfile,
              tasks: updatedTasks,
              transactions: updatedTxs,
              vouchers: cur.vouchers,
              lastSpinTimestamp: updatedSpinTs,
              lastSpinDate: updatedSpinDate,
              lastCheckinTimestamp: updatedCheckinTs,
              updatedAt: Date.now(),
              updatedBy: currentView,
            })
          );
        } catch (err) {
          console.warn('Error syncing account changes to cloud:', err);
        } finally {
          setIsSyncingBalance(false);
        }
      };

      const promise = performCloudSave();
      pendingSyncPromiseRef.current = promise;
      try {
        await promise;
      } finally {
        if (pendingSyncPromiseRef.current === promise) {
          pendingSyncPromiseRef.current = null;
        }
      }
    },
    [currentView]
  );

  // Audio mute toggle
  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    soundEffects.enabled = next;
    if (next) soundEffects.playTick(1.2);
  };

  // Admin view access control: Protected with PIN
  const handleOpenAdminAccess = () => {
    if (isAdminAuthenticated) {
      setCurrentView('admin');
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('view', 'admin');
        window.history.replaceState({}, '', url.toString());
      }
    } else {
      setIsAdminPinModalOpen(true);
    }
  };

  const handleAdminPinSuccess = () => {
    setIsAdminAuthenticated(true);
    setIsAdminPinModalOpen(false);
    setCurrentView('admin');
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('view', 'admin');
      window.history.replaceState({}, '', url.toString());
    }
  };

  const handleExitAdminView = () => {
    setIsAdminAuthenticated(false);
    setCurrentView('client');
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('view', 'client');
      window.history.replaceState({}, '', url.toString());
    }
  };

  // Client user logout
  const handleCustomerLogout = () => {
    logoutCustomer();
    setCurrentUserAccount(null);
    setNeedsPhoneUpdate(false);
    setUser(DEFAULT_USER);
    setTasks(INITIAL_TASKS);
    setTransactions([]);
    setLastSpinTimestamp(0);
    setLastSpinDate('');
    setLastCheckinTimestamp(0);
    setIsAuthModalOpen(true);
  };

  // Grant minutes to user and advance levels
  const creditUserMinutes = (minutesAdded: number) => {
    const prev = stateRef.current.user;
    const newTotalEarned = prev.totalEarnedAllTime + minutesAdded;
    const { currentTier, targetMinutes } = calculateUserLevel(newTotalEarned);

    if (currentTier.tier > prev.levelTier) {
      soundEffects.playWin();
      try {
        confetti({
          particleCount: 100,
          spread: 80,
          origin: { y: 0.5 },
        });
      } catch {
        // Ignore
      }
      setCloudToast({
        message: `🎉 ¡Subiste de Rango! Ahora eres ${currentTier.name}`,
        type: 'success',
      });
    }

    const updatedUser: UserProfile = {
      ...prev,
      minutesBalance: prev.minutesBalance + minutesAdded,
      totalEarnedAllTime: newTotalEarned,
      level: currentTier.name,
      levelTier: currentTier.tier,
      nextLevelTarget: targetMinutes,
    };

    setUser(updatedUser);
    return updatedUser;
  };

  // Roulette spin win handler
  const handleSpinWin = (minutesWon: number) => {
    const now = Date.now();
    const todayStr = getTodayDateString(new Date(now));
    setLastSpinTimestamp(now);
    setLastSpinDate(todayStr);

    let updatedUser = stateRef.current.user;
    let newTx: Transaction;
    const clientUser = stateRef.current.currentUserAccount?.username || user.name;
    const clientDisplayName = stateRef.current.currentUserAccount?.displayName || user.name;

    if (minutesWon > 0) {
      updatedUser = creditUserMinutes(minutesWon);
      newTx = {
        id: `tx_${now}`,
        type: 'roulette',
        title: 'Ruleta Diaria de la Suerte',
        subtitle: `Premio obtenido: +${minutesWon} min`,
        minutes: minutesWon,
        timestamp: now,
        status: 'completed',
        username: clientUser,
        userName: clientDisplayName,
      };
    } else {
      newTx = {
        id: `tx_${now}`,
        type: 'roulette',
        title: 'Ruleta Diaria - Vuelve a intentar',
        subtitle: 'Tirada sin premio adicional',
        minutes: 0,
        timestamp: now,
        status: 'completed',
        username: clientUser,
        userName: clientDisplayName,
      };
    }

    recordGlobalTransaction(newTx);
    const updatedTxs = [newTx, ...stateRef.current.transactions];
    setTransactions(updatedTxs);

    syncAccountChanges({
      profile: updatedUser,
      transactions: updatedTxs,
      lastSpinTimestamp: now,
      lastSpinDate: todayStr,
    });
  };

  // Task claim handler
  const handleClaimTask = (
    taskId: string,
    minutes: number,
    taskTitle: string
  ) => {
    if (taskId === 'task-2') return;
    const now = Date.now();
    let updatedUser = stateRef.current.user;
    let updatedTasks = stateRef.current.tasks;
    let updatedCheckinTime = stateRef.current.lastCheckinTimestamp;
    let newTx: Transaction;

    if (taskId === 'task-checkin') {
      const curStreak = updatedUser.streakDays || 0;
      let newStreak = curStreak + 1;
      const prevCheckin = updatedUser.lastCheckinTimestamp || 0;

      if (prevCheckin > 0) {
        const diff = getCalendarDayDifference(new Date(prevCheckin), new Date(now));
        if (diff > 1) {
          newStreak = 1;
        } else if (diff === 0) {
          newStreak = Math.max(1, curStreak);
        }
      }

      // Base: 5 minutes for scanning QR
      const baseMinutes = 5;
      let extraMinutes = 0;
      let isMilestone = false;

      if (newStreak > 1) {
        if (newStreak % 5 === 0) {
          // Hitos especiales: Cada 5 días de racha (Día 5, Día 10, Día 15...), en vez de 1 minuto extra, otorga un bono especial de +5 minutos extras.
          extraMinutes = 5;
          isMilestone = true;
        } else {
          // Suma +1 minuto extra por cada día consecutivo de racha.
          extraMinutes = 1;
        }
      }

      const totalMinutes = baseMinutes + extraMinutes;

      updatedCheckinTime = now;
      setLastCheckinTimestamp(now);

      updatedTasks = updatedTasks.map((t) =>
        t.id === 'task-checkin' ? { ...t, completed: true, claimable: false } : t
      );
      setTasks(updatedTasks);

      const newTotalEarned = updatedUser.totalEarnedAllTime + totalMinutes;
      const { currentTier, targetMinutes } = calculateUserLevel(newTotalEarned);

      updatedUser = {
        ...updatedUser,
        minutesBalance: updatedUser.minutesBalance + totalMinutes,
        totalEarnedAllTime: newTotalEarned,
        level: currentTier.name,
        levelTier: currentTier.tier,
        nextLevelTarget: targetMinutes,
        streakDays: newStreak,
        lastCheckinTimestamp: now,
      };
      setUser(updatedUser);

      if (isMilestone) {
        soundEffects.playWin();
        try {
          confetti({
            particleCount: 110,
            spread: 85,
            origin: { y: 0.55 },
            colors: ['#f59e0b', '#ef4444', '#10b981', '#38bdf8'],
          });
        } catch {
          // Ignore
        }
        setCloudToast({
          message: `🔥 ¡HITO ESPECIAL DÍA ${newStreak}! 5 min base + 5 min bono especial = ¡+10 MINUTOS!`,
          type: 'success',
        });
      } else if (extraMinutes > 0) {
        setCloudToast({
          message: `🔥 ¡Día ${newStreak} de racha consecutivo! 5 min base + 1 min extra = +${totalMinutes} min`,
          type: 'success',
        });
      } else {
        setCloudToast({
          message: `🔥 ¡Visita presencial registrada! +5 min base para iniciar tu racha en sala`,
          type: 'success',
        });
      }

      // ANTI-FRAUD REFERRAL LOGIC:
      // When a user registered via a referral link performs their FIRST in-person check-in,
      // the system credits +20 minutes automatically to the referrer in Firebase!
      const currentAcc = stateRef.current.currentUserAccount;
      let shouldAwardReferral = false;
      if (
        currentAcc &&
        currentAcc.referredBy &&
        !currentAcc.referralBonusAwarded &&
        (prevCheckin === 0 || !currentAcc.referralBonusAwarded)
      ) {
        shouldAwardReferral = true;
        creditReferralBonus(currentAcc.referredBy, currentAcc.username)
          .then((credited) => {
            if (credited) {
              setCloudToast({
                message: `🎉 ¡Bono de referido activado! Se acreditaron automáticamente +20 min a tu amigo @${currentAcc.referredBy} por tu primera visita presencial.`,
                type: 'success',
              });
            }
          })
          .catch((err) => {
            console.warn('Error applying deferred referral bonus in Firebase:', err);
          });
      }

      const clientUser = stateRef.current.currentUserAccount?.username || user.name;
      const clientDisplayName = stateRef.current.currentUserAccount?.displayName || user.name;

      newTx = {
        id: `tx_${now}`,
        type: 'task',
        title: isMilestone ? `Hito de Racha Día ${newStreak} · Check-in Presencial` : 'Check-in Presencial / Bono de Racha',
        subtitle: isMilestone
          ? `5 min base + 5 min bono especial por hito de ${newStreak} días de racha`
          : extraMinutes > 0
          ? `5 min base + 1 min extra por racha de ${newStreak} días consecutivos`
          : 'Check-in presencial con código del cartel físico (5 min base)',
        minutes: totalMinutes,
        timestamp: now,
        status: 'completed',
        username: clientUser,
        userName: clientDisplayName,
      };
      recordGlobalTransaction(newTx);
    } else {
      const clientUser = stateRef.current.currentUserAccount?.username || user.name;
      const clientDisplayName = stateRef.current.currentUserAccount?.displayName || user.name;

      if (taskId !== 'task-4') {
        updatedTasks = updatedTasks.map((t) =>
          t.id === taskId ? { ...t, completed: true, claimable: false } : t
        );
        setTasks(updatedTasks);
      }
      updatedUser = creditUserMinutes(minutes);

      newTx = {
        id: `tx_${now}`,
        type: 'task',
        title: taskTitle,
        subtitle: `Misión completada (+${minutes}m)`,
        minutes: minutes,
        timestamp: now,
        status: 'completed',
        username: clientUser,
        userName: clientDisplayName,
      };
      recordGlobalTransaction(newTx);
    }

    const updatedTxs = [newTx, ...stateRef.current.transactions];
    setTransactions(updatedTxs);

    syncAccountChanges({
      profile: updatedUser,
      tasks: updatedTasks,
      transactions: updatedTxs,
      lastCheckinTimestamp: updatedCheckinTime,
      ...(taskId === 'task-checkin' && stateRef.current.currentUserAccount?.referredBy
        ? { referralBonusAwarded: true }
        : {}),
    });
  };

  // Submit Monthly Pass survey once per account and credit +15 minutes
  const handleSubmitMonthlyPassSurvey = async (answers: {
    preferredPass: MonthlyPassSurveyResponse['preferredPass'];
    deliveryPreference: MonthlyPassSurveyResponse['deliveryPreference'];
    visitFrequency: MonthlyPassSurveyResponse['visitFrequency'];
  }): Promise<{ ok: boolean; message: string; response?: MonthlyPassSurveyResponse }> => {
    const activeAccount = stateRef.current.currentUserAccount;
    if (!activeAccount) {
      return {
        ok: false,
        message: 'Debes iniciar sesión con tu cuenta para enviar la encuesta y recibir los +15 minutos.',
      };
    }

    const cleanUsername = activeAccount.username.trim().toLowerCase();

    // Check local & cloud records to guarantee one-time submission per account
    if (activeAccount.monthlyPassSurvey || monthlyPassSurveys[cleanUsername]) {
      return {
        ok: false,
        message: 'Ya respondiste esta encuesta anteriormente con tu cuenta.',
        response: activeAccount.monthlyPassSurvey || monthlyPassSurveys[cleanUsername],
      };
    }

    const [freshAcc, cloudSurvey] = await Promise.all([
      fetchUserAccount(cleanUsername),
      fetchMonthlyPassSurveyFromCloud(cleanUsername),
    ]);

    if (freshAcc?.monthlyPassSurvey || cloudSurvey) {
      const existing = freshAcc?.monthlyPassSurvey || cloudSurvey!;
      setMonthlyPassSurveys((prev) => ({ ...prev, [cleanUsername]: existing }));
      if (freshAcc && !activeAccount.monthlyPassSurvey) {
        applyUserAccount(freshAcc, false);
      }
      return {
        ok: false,
        message: 'Tu cuenta ya tiene una respuesta registrada para esta encuesta.',
        response: existing,
      };
    }

    const now = Date.now();
    const rewardMinutes = 15;
    const displayName = activeAccount.displayName || activeAccount.profile?.name || cleanUsername;

    const surveyResponse: MonthlyPassSurveyResponse = {
      username: cleanUsername,
      displayName,
      preferredPass: answers.preferredPass,
      deliveryPreference: answers.deliveryPreference,
      visitFrequency: answers.visitFrequency,
      submittedAt: now,
      rewardMinutes,
    };

    await saveMonthlyPassSurveyToCloud(surveyResponse);
    setMonthlyPassSurveys((prev) => ({
      ...prev,
      [cleanUsername]: surveyResponse,
    }));

    const updatedUser = creditUserMinutes(rewardMinutes);
    const newTx: Transaction = {
      id: `tx_${now}_survey`,
      type: 'bonus',
      title: 'Encuesta: Pases Mensuales',
      subtitle: 'Recompensa única por completar encuesta (+15 min)',
      minutes: rewardMinutes,
      timestamp: now,
      status: 'completed',
      username: cleanUsername,
      userName: displayName,
    };

    recordGlobalTransaction(newTx);
    const updatedTxs = [newTx, ...stateRef.current.transactions];
    setTransactions(updatedTxs);

    await syncAccountChanges({
      profile: updatedUser,
      transactions: updatedTxs,
      monthlyPassSurvey: surveyResponse,
    });

    setCloudToast({
      message: '🎉 ¡Encuesta registrada! Se acreditaron +15 minutos a tu cuenta.',
      type: 'success',
    });

    return {
      ok: true,
      message: '¡Respuesta registrada! Se acreditaron +15 minutos a tu cuenta.',
      response: surveyResponse,
    };
  };

  // Create voucher from client - ensures balance is persisted in DB first, then saves voucher to Firebase
  const handleCreateVoucher = async (
    voucher: RedeemVoucher
  ): Promise<{ ok: boolean; availableBalance?: number; message?: string }> => {
    const withTimeout = <T,>(p: Promise<T>, ms = 6000): Promise<T | null> =>
      Promise.race([
        p,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
      ]);

    try {
      // 1. Wait for any in-flight minute credit / profile save to finish writing to DB
      if (pendingSyncPromiseRef.current) {
        try {
          await withTimeout(pendingSyncPromiseRef.current, 6000);
        } catch (syncErr) {
          console.warn('Pending balance sync warning:', syncErr);
        }
      }

      const cur = stateRef.current;
      const activeAcc = cur.currentUserAccount;

      // 2. Ensure latest client balance is flushed to Firebase right now before creating the voucher
      if (activeAcc) {
        const latestAccount: UserAccount = {
          ...activeAcc,
          profile: cur.user,
          tasks: cur.tasks,
          transactions: cur.transactions,
          lastSpinTimestamp: cur.lastSpinTimestamp,
          lastSpinDate: cur.lastSpinDate,
          lastCheckinTimestamp: cur.lastCheckinTimestamp,
        };
        try {
          await withTimeout(saveAccountToCloud(latestAccount), 6000);
        } catch (saveErr) {
          console.warn('Failed flushing account before voucher creation:', saveErr);
        }

        let dbBalance = cur.user.minutesBalance;
        try {
          const dbAccount = await withTimeout(fetchUserAccount(activeAcc.username), 6000);
          if (dbAccount?.profile?.minutesBalance !== undefined) {
            dbBalance = dbAccount.profile.minutesBalance;
          }
        } catch (fetchErr) {
          console.warn('Error fetching live balance from DB:', fetchErr);
        }

        if (dbBalance < voucher.minutes) {
          return {
            ok: false,
            availableBalance: dbBalance,
            message: `Saldo insuficiente en la base de datos: solicitaste ${voucher.minutes} min, pero solo tienes ${dbBalance} minutos disponibles.`,
          };
        }
      }

      const enrichedVoucher: RedeemVoucher = {
        ...voucher,
        userKey: activeAcc?.username || voucher.userKey || voucher.userName,
      };

      const updatedList = [
        enrichedVoucher,
        ...stateRef.current.vouchers.filter(
          (v) => v.id !== voucher.id && v.code !== voucher.code
        ),
      ];
      setVouchers(updatedList);
      saveStoredVouchers(updatedList);

      try {
        await withTimeout(syncVoucherToCloud(enrichedVoucher), 6000);
      } catch (cloudErr) {
        console.warn('Voucher saved locally; cloud sync warning:', cloudErr);
      }

      return { ok: true };
    } catch (err) {
      console.error('Unexpected error creating voucher:', err);
      return {
        ok: false,
        availableBalance: stateRef.current.user.minutesBalance,
        message: 'Ocurrió un error al guardar el cupón en la base de datos. Intenta nuevamente.',
      };
    }
  };

  // Confirm redemption and deduct minutes directly from the voucher owner's Firebase account
  const handleConfirmRedemption = async (
    voucher: RedeemVoucher,
    resolvedOwner?: UserAccount | null
  ) => {
    const now = Date.now();
    let targetOwner = resolvedOwner || null;
    if (!targetOwner) {
      try {
        targetOwner = await resolveVoucherOwnerFresh(voucher);
      } catch (err) {
        console.warn('Error resolving voucher owner on confirm:', err);
      }
    }

    const newTx: Transaction = {
      id: `tx_${now}`,
      type: 'redeem',
      title: `Canje de Minutos en ${STORE_NAME}`,
      subtitle: `Voucher: ${voucher.code} · ${targetOwner?.displayName || voucher.userName}`,
      minutes: -voucher.minutes,
      timestamp: now,
      voucherCode: voucher.code,
      status: 'completed',
      username: targetOwner?.username || voucher.userKey || voucher.userName,
      userName: targetOwner?.displayName || voucher.userName,
    };

    // Update voucher status across memory, storage, and Firebase
    const updatedVouchers = stateRef.current.vouchers.map((v) =>
      v.id === voucher.id || v.code === voucher.code
        ? { ...v, status: 'redeemed' as const, redeemedAt: now }
        : v
    );
    setVouchers(updatedVouchers);
    saveStoredVouchers(updatedVouchers);

    try {
      await confirmCloudVoucher(voucher);
    } catch (err) {
      console.warn('Error confirming voucher in Firebase:', err);
    }

    try {
      await recordGlobalTransaction(newTx);
    } catch (err) {
      console.warn('Error recording global transaction:', err);
    }

    if (targetOwner) {
      const currentOwnerBalance = targetOwner.profile?.minutesBalance ?? 0;
      const updatedOwnerProfile: UserProfile = {
        ...targetOwner.profile,
        minutesBalance: Math.max(0, currentOwnerBalance - voucher.minutes),
      };
      const updatedOwnerTxs = [newTx, ...(targetOwner.transactions || [])];
      const updatedOwnerAccount: UserAccount = {
        ...targetOwner,
        profile: updatedOwnerProfile,
        transactions: updatedOwnerTxs,
      };

      // Persist deducted balance to the target user's Firebase document immediately
      try {
        await saveAccountToCloud(updatedOwnerAccount);
      } catch (err) {
        console.warn('Error saving deducted owner balance to Firebase:', err);
      }

      setAllAccounts((prev) => ({
        ...prev,
        [updatedOwnerAccount.username]: updatedOwnerAccount,
      }));

      // If this customer happens to be the active browser session, sync local state too
      if (stateRef.current.currentUserAccount?.username === updatedOwnerAccount.username) {
        setCurrentUserAccount(updatedOwnerAccount);
        setUser(updatedOwnerProfile);
        setTransactions(updatedOwnerTxs);
        saveStoredUser(updatedOwnerProfile);
        saveStoredTransactions(updatedOwnerTxs);
      }
      return;
    }

    // Fallback for local-only unauthenticated demo mode
    const curUser = stateRef.current.user;
    const updatedUser: UserProfile = {
      ...curUser,
      minutesBalance: Math.max(0, curUser.minutesBalance - voucher.minutes),
    };
    setUser(updatedUser);
    const updatedTxs = [newTx, ...stateRef.current.transactions];
    setTransactions(updatedTxs);
    await syncAccountChanges({
      profile: updatedUser,
      transactions: updatedTxs,
    });
  };

  return (
    <div className="min-h-screen bg-[#07090e] text-slate-100 flex flex-col font-sans selection:bg-emerald-500 selection:text-slate-950">
      {/* Top Navbar */}
      <Navbar
        currentView={currentView}
        userName={currentUserAccount?.displayName || user.name}
        clientMinutes={user.minutesBalance}
        soundEnabled={soundEnabled}
        isLoggedIn={!!currentUserAccount}
        onToggleSound={toggleSound}
        onOpenAdminAccess={handleOpenAdminAccess}
        onExitAdminView={handleExitAdminView}
        onOpenAuthModal={() => setIsAuthModalOpen(true)}
        onLogout={handleCustomerLogout}
      />

      {/* Real-time Notification Banner */}
      {cloudToast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 max-w-md w-11/12 animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="bg-emerald-950/95 border border-emerald-500/60 text-emerald-200 px-4 py-3 rounded-2xl shadow-2xl flex items-center justify-between gap-3 backdrop-blur-md">
            <div className="flex items-center gap-2.5 text-xs font-medium">
              <Zap className="w-4 h-4 text-emerald-400 shrink-0 fill-emerald-400" />
              <span>{cloudToast.message}</span>
            </div>
            <button
              onClick={() => setCloudToast(null)}
              className="text-emerald-400 hover:text-white p-1 rounded-lg cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6">
        {currentView === 'client' ? (
          isRulesViewOpen ? (
            <RulesAndHelpView onBack={() => setIsRulesViewOpen(false)} />
          ) : (
            <ClientView
              user={user}
              tasks={tasks}
              vouchers={vouchers}
              username={currentUserAccount?.username || user.name}
              lastSpinTimestamp={lastSpinTimestamp}
              lastSpinDate={lastSpinDate}
              lastCheckinTimestamp={lastCheckinTimestamp}
              dailyStoreCode={dailyStoreCode}
              onSpinWin={handleSpinWin}
              onClaimTask={handleClaimTask}
              onCreateVoucher={handleCreateVoucher}
              isSyncingBalance={isSyncingBalance}
              onOpenAdminAccess={handleOpenAdminAccess}
              onOpenRules={() => setIsRulesViewOpen(true)}
              isLoggedIn={!!currentUserAccount}
              monthlyPassSurvey={
                currentUserAccount
                  ? currentUserAccount.monthlyPassSurvey ||
                    monthlyPassSurveys[currentUserAccount.username.toLowerCase()] ||
                    null
                  : null
              }
              onOpenAuthModal={() => setIsAuthModalOpen(true)}
              onSubmitMonthlyPassSurvey={handleSubmitMonthlyPassSurvey}
            />
          )
        ) : (
          <AdminView
            user={user}
            vouchers={vouchers}
            transactions={mergedGlobalTransactions}
            allAccounts={allAccounts}
            monthlyPassSurveys={monthlyPassSurveys}
            dailyStoreCode={dailyStoreCode}
            onConfirmRedemption={handleConfirmRedemption}
            onSwitchToClientView={handleExitAdminView}
            onRefreshAccounts={async () => {
              const latest = await fetchAllAccounts();
              setAllAccounts(latest);
            }}
            onAdminAccountUpdated={(updatedAccount, newTx, previousUsername) => {
              setAllAccounts((prev) => {
                const next = { ...prev };
                if (previousUsername && previousUsername !== updatedAccount.username) {
                  delete next[previousUsername];
                }
                next[updatedAccount.username] = updatedAccount;
                return next;
              });
              if (newTx) {
                setGlobalTransactions((prev) => [
                  newTx,
                  ...prev.filter((t) => t.id !== newTx.id),
                ]);
              }
              const activeUsername = stateRef.current.currentUserAccount?.username;
              if (
                activeUsername &&
                (activeUsername === updatedAccount.username || activeUsername === previousUsername)
              ) {
                applyUserAccount(updatedAccount, false);
              }
            }}
            onAdminAccountDeleted={(deletedUsername) => {
              setAllAccounts((prev) => {
                const next = { ...prev };
                delete next[deletedUsername];
                return next;
              });
              if (stateRef.current.currentUserAccount?.username === deletedUsername) {
                handleCustomerLogout();
              }
            }}
            onDeleteSurveyResponse={async (username) => {
              const cleanKey = username.trim().toLowerCase();
              const ok = await deleteMonthlyPassSurveyFromCloud(cleanKey);
              if (ok) {
                setMonthlyPassSurveys((prev) => {
                  const next = { ...prev };
                  delete next[cleanKey];
                  return next;
                });
                setAllAccounts((prev) => {
                  const existing = prev[cleanKey];
                  if (!existing || !existing.monthlyPassSurvey) return prev;
                  const updated = { ...existing };
                  delete updated.monthlyPassSurvey;
                  return { ...prev, [cleanKey]: updated };
                });
                if (stateRef.current.currentUserAccount?.username.toLowerCase() === cleanKey) {
                  const updatedCur = { ...stateRef.current.currentUserAccount };
                  delete updatedCur.monthlyPassSurvey;
                  stateRef.current.currentUserAccount = updatedCur;
                  setCurrentUserAccount(updatedCur);
                }
              }
              return ok;
            }}
          />
        )}
      </main>

      {/* Discreet Version Footer */}
      <footer className="border-t border-slate-900/80 py-3 px-4 text-center print:hidden">
        <p className="text-[11px] font-mono text-slate-500">
          {STORE_NAME} · <span className="text-slate-400 font-semibold">{APP_VERSION}</span>
        </p>
      </footer>

      {/* Client Registration & Login Modal */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        canDismiss={!!currentUserAccount}
        onAuthSuccess={(account) => applyUserAccount(account)}
      />

      {/* Blocking Phone Update Modal for existing accounts with missing/invalid phone */}
      <PhoneUpdateModal
        isOpen={!!currentUserAccount && needsPhoneUpdate && currentView === 'client' && !isAuthModalOpen}
        account={currentUserAccount}
        onPhoneUpdated={(updatedAccount) => {
          applyUserAccount(updatedAccount, true);
          setCloudToast({
            message: '¡Número de teléfono actualizado correctamente!',
            type: 'success',
          });
        }}
        onLogout={handleCustomerLogout}
      />

      {/* Cashier / Admin Protected PIN Access Modal */}
      <AdminPinModal
        isOpen={isAdminPinModalOpen}
        onClose={() => setIsAdminPinModalOpen(false)}
        onSuccess={handleAdminPinSuccess}
      />

      {/* Offline Status Banner */}
      <OfflineIndicator />
    </div>
  );
}
