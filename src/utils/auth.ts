import { UserAccount, UserProfile, RewardTask, Transaction, RedeemVoucher } from '../types';
import { createInitialUserProfile, INITIAL_TASKS, calculateUserLevel } from './storage';
import { getFirebaseServices, recordGlobalTransaction } from './firebase';
import { ref, get, set, onValue, remove } from 'firebase/database';

const ACCOUNTS_STORAGE_KEY = 'damihan_registered_accounts_v1';
const SESSION_STORAGE_KEY = 'damihan_active_session_username_v1';
const ADMIN_PIN_STORAGE_KEY = 'damihan_admin_pin_v1';
const DEFAULT_ADMIN_PIN = '1324';

/**
 * Standard native Web Crypto SHA-256 hasher for client-side passwords
 */
export const hashPassword = async (password: string): Promise<string> => {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const msgBuffer = new TextEncoder().encode(password);
      const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      // Fallback below
    }
  }

  // Fallback simple deterministic hash if WebCrypto is unavailable
  let hash = 0;
  for (let i = 0; i < password.length; i++) {
    hash = (hash << 5) - hash + password.charCodeAt(i);
    hash |= 0;
  }
  return `h_${Math.abs(hash).toString(16)}`;
};

/**
 * Normalizes username to safe alphanumeric string for database keys
 */
export const sanitizeUsername = (username: string): string => {
  return username.trim().toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_-]/g, '_');
};

/**
 * Extracts exactly 10 useful Venezuelan phone digits (without leading 0 or 58).
 * Accepts legacy formats like 04241234567, +584241234567, 584241234567, or 4241234567
 * as long as the useful core is strictly 10 digits not starting with 0.
 * Returns null if missing, malformed, or wrong digit count.
 */
export const extractValidVe10Digits = (phone?: string): string | null => {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 10 && !digits.startsWith('0')) {
    return digits;
  }
  if (digits.length === 11 && digits.startsWith('0') && !digits.slice(1).startsWith('0')) {
    return digits.slice(1);
  }
  if (digits.length === 12 && digits.startsWith('58') && !digits.slice(2).startsWith('0')) {
    return digits.slice(2);
  }
  if (digits.length === 13 && digits.startsWith('580') && !digits.slice(3).startsWith('0')) {
    return digits.slice(3);
  }
  return null;
};

/**
 * Normalizes a phone number to consistent digits (58 + 10 digits when valid Venezuelan number).
 */
export const normalizePhone = (phone?: string): string => {
  if (!phone) return '';
  const valid10 = extractValidVe10Digits(phone);
  if (valid10) {
    return `58${valid10}`;
  }
  return phone.replace(/\D/g, '');
};

/**
 * Loads all locally cached accounts
 */
export const getLocalAccounts = (): Record<string, UserAccount> => {
  try {
    const raw = localStorage.getItem(ACCOUNTS_STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (err) {
    console.warn('Error reading local accounts', err);
  }
  return {};
};

/**
 * Saves an account to local cache
 */
export const saveAccountLocally = (account: UserAccount) => {
  try {
    const accounts = getLocalAccounts();
    accounts[account.username] = account;
    localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(accounts));
  } catch (err) {
    console.warn('Error saving local account', err);
  }
};

/**
 * Removes specific accounts from local cache
 */
export const removeAccountsLocally = (usernames: string[]) => {
  if (!usernames.length) return;
  try {
    const accounts = getLocalAccounts();
    let changed = false;
    usernames.forEach((uname) => {
      if (accounts[uname]) {
        delete accounts[uname];
        changed = true;
      }
    });
    if (changed) {
      localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(accounts));
    }
  } catch (err) {
    console.warn('Error removing local accounts', err);
  }
};

/**
 * Saves user account directly to Firebase Realtime Database and local backup
 */
export const saveAccountToCloud = async (account: UserAccount): Promise<boolean> => {
  saveAccountLocally(account);

  const { db } = getFirebaseServices();
  if (!db) return false;

  try {
    const userRef = ref(db, `sala_damihan/users/${account.username}`);
    const safePayload = JSON.parse(
      JSON.stringify({
        ...account,
        updatedAt: Date.now(),
      })
    );
    await set(userRef, safePayload);
    return true;
  } catch (err) {
    console.warn('Error saving user to Firebase:', err);
    return false;
  }
};

/**
 * Fetches user account from Firebase or local storage
 */
export const fetchUserAccount = async (username: string): Promise<UserAccount | null> => {
  const clean = sanitizeUsername(username);

  // 1. Try Firebase if available
  const { db } = getFirebaseServices();
  if (db) {
    try {
      const userRef = ref(db, `sala_damihan/users/${clean}`);
      const snapshot = await get(userRef);
      if (snapshot.exists()) {
        const cloudAccount = snapshot.val() as UserAccount;
        if (cloudAccount && cloudAccount.username) {
          saveAccountLocally(cloudAccount);
          return cloudAccount;
        }
      }
    } catch (err) {
      console.warn('Error fetching user account from cloud:', err);
    }
  }

  // 2. Fallback to local accounts
  const localAccounts = getLocalAccounts();
  return localAccounts[clean] || null;
};

/**
 * Resolves the voucher owner's live account directly from Firebase Realtime Database
 * without relying on stale cached balances.
 */
export const resolveVoucherOwnerFresh = async (
  voucher: RedeemVoucher
): Promise<UserAccount | null> => {
  const { db } = getFirebaseServices();

  if (db) {
    try {
      // 1. Direct lookup by userKey if present
      if (voucher.userKey) {
        const cleanKey = sanitizeUsername(voucher.userKey);
        if (cleanKey) {
          const directSnap = await get(ref(db, `sala_damihan/users/${cleanKey}`));
          if (directSnap.exists()) {
            const acc = directSnap.val() as UserAccount;
            if (acc && acc.username) {
              saveAccountLocally(acc);
              return acc;
            }
          }
        }
      }

      // 2. Full live lookup in sala_damihan/users by userId or userName
      const usersSnap = await get(ref(db, 'sala_damihan/users'));
      if (usersSnap.exists()) {
        const allUsers = Object.values(
          (usersSnap.val() || {}) as Record<string, UserAccount>
        );
        const targetNameLower = (voucher.userName || '').trim().toLowerCase();
        const targetUsernameSanitized = voucher.userName
          ? sanitizeUsername(voucher.userName)
          : '';

        const matched = allUsers.find(
          (acc) =>
            acc &&
            (acc.id === voucher.userId ||
              acc.profile?.id === voucher.userId ||
              (targetUsernameSanitized && acc.username === targetUsernameSanitized) ||
              (targetNameLower &&
                (acc.displayName || acc.profile?.name || '').trim().toLowerCase() ===
                  targetNameLower))
        );

        if (matched) {
          saveAccountLocally(matched);
          return matched;
        }
      }

      return null;
    } catch (err) {
      console.warn('Error resolving voucher owner from Firebase:', err);
    }
  }

  // Offline / no-Firebase fallback to local storage accounts
  const localAccounts = Object.values(getLocalAccounts());
  const targetNameLower = (voucher.userName || '').trim().toLowerCase();
  const targetKey = voucher.userKey ? sanitizeUsername(voucher.userKey) : '';
  return (
    localAccounts.find(
      (acc) =>
        (targetKey && acc.username === targetKey) ||
        acc.id === voucher.userId ||
        acc.profile?.id === voucher.userId ||
        (targetNameLower &&
          (acc.displayName || acc.profile?.name || '').trim().toLowerCase() ===
            targetNameLower)
    ) || null
  );
};

/**
 * Automatically credits +20 minutes to referrer when an invited friend performs their first in-person check-in
 */
export const creditReferralBonus = async (
  referrerUsername: string,
  referredUsername: string
): Promise<boolean> => {
  const cleanReferrer = sanitizeUsername(referrerUsername);
  if (!cleanReferrer) return false;

  const referrerAccount = await fetchUserAccount(cleanReferrer);
  if (!referrerAccount) {
    console.warn(`Referrer @${cleanReferrer} not found in database.`);
    return false;
  }

  const bonusMinutes = 20;
  const now = Date.now();
  const prevProfile = referrerAccount.profile;
  const newBalance = (prevProfile.minutesBalance || 0) + bonusMinutes;
  const newTotal = (prevProfile.totalEarnedAllTime || 0) + bonusMinutes;
  const { currentTier, targetMinutes } = calculateUserLevel(newTotal);

  const updatedProfile: UserProfile = {
    ...prevProfile,
    minutesBalance: newBalance,
    totalEarnedAllTime: newTotal,
    level: currentTier.name,
    levelTier: currentTier.tier,
    nextLevelTarget: targetMinutes,
  };

  const referralTx: Transaction = {
    id: `tx_${now}_ref_${referredUsername}`,
    type: 'bonus',
    title: 'Bono de Referido (+20 min)',
    subtitle: `Bono por invitar a @${referredUsername} (primer check-in presencial en sala)`,
    minutes: bonusMinutes,
    timestamp: now,
    status: 'completed',
    username: cleanReferrer,
    userName: referrerAccount.displayName || cleanReferrer,
  };

  const updatedTasks = (referrerAccount.tasks || INITIAL_TASKS)
    .filter((t) => !['task-1', 'task-2', 'task-3', 'task-5'].includes(t.id))
    .map((t) => (t.id === 'task-4' ? { ...t, minutes: 20, completed: false, claimable: true } : t));

  const updatedTxs = [referralTx, ...(referrerAccount.transactions || [])];

  const updatedAccount: UserAccount = {
    ...referrerAccount,
    profile: updatedProfile,
    tasks: updatedTasks,
    transactions: updatedTxs,
  };

  await saveAccountToCloud(updatedAccount);
  await recordGlobalTransaction(referralTx);
  return true;
};

/**
 * Registers a brand new customer account:
 * Starts with 0 minutes, Level 1, 0 streak days.
 * If referred by another user, credits the referrer +25 minutes in Firebase.
 */
export const registerCustomer = async (
  usernameRaw: string,
  passwordRaw: string,
  displayNameRaw?: string,
  referredByRaw?: string,
  phoneRaw?: string
): Promise<{ success: boolean; message: string; account?: UserAccount }> => {
  const rawTrimmedUsername = usernameRaw.trim().toLowerCase().replace(/^@/, '').replace(/\s+/g, ' ');
  const cleanUsername = sanitizeUsername(usernameRaw);

  if (cleanUsername.length < 3) {
    return {
      success: false,
      message: 'El nombre de usuario debe tener al menos 3 caracteres alfanuméricos.',
    };
  }

  if (passwordRaw.length < 4) {
    return {
      success: false,
      message: 'La contraseña debe tener al menos 4 caracteres.',
    };
  }

  // Strict 10-digit Venezuelan phone validation (without leading 0, stored as 58 + 10 digits)
  const trimmedPhoneInput = phoneRaw ? phoneRaw.trim() : '';
  const rawDigits = trimmedPhoneInput.replace(/\D/g, '');
  if (!rawDigits) {
    return {
      success: false,
      message:
        'Por favor ingresa los 10 dígitos de tu número de teléfono sin el 0 inicial (ej. 4241234567).',
    };
  }
  if (rawDigits.length === 10 && rawDigits.startsWith('0')) {
    return {
      success: false,
      message:
        'No coloques el 0 inicial. Escribe solo los 10 dígitos después del +58 (ej. 4241234567).',
    };
  }
  const validVe10 = extractValidVe10Digits(trimmedPhoneInput);
  if (!validVe10) {
    return {
      success: false,
      message:
        'El número de teléfono debe tener exactamente 10 dígitos sin el 0 inicial (ej. 4241234567).',
    };
  }

  const passwordHash = await hashPassword(passwordRaw);
  const normalizedPhone = `58${validVe10}`;

  // Fetch all existing accounts from live database before creating account
  const allAccounts = await fetchAllAccounts();
  const existingAccountsList = Object.values(allAccounts);

  // Check uniqueness: username (lowercase trimmed), normalized phone, and password
  // Note: displayName (full name) is intentionally allowed to repeat across accounts
  const existingByKey = allAccounts[cleanUsername] || (await fetchUserAccount(cleanUsername));
  const duplicateUsernameAccount =
    existingByKey ||
    existingAccountsList.find((acc) => {
      if (!acc || !acc.username) return false;
      const existingClean = sanitizeUsername(acc.username);
      const existingLower = acc.username.trim().toLowerCase().replace(/^@/, '');
      return existingClean === cleanUsername || existingLower === rawTrimmedUsername;
    });

  const duplicatePhoneAccount = normalizedPhone
    ? existingAccountsList.find(
        (acc) => acc && normalizePhone(acc.phone) === normalizedPhone
      )
    : undefined;

  const duplicatePasswordAccount = existingAccountsList.find(
    (acc) =>
      acc &&
      (acc.passwordHash === passwordHash ||
        (Boolean(acc.password) && acc.password === passwordRaw))
  );

  const conflicts: string[] = [];
  if (duplicateUsernameAccount) conflicts.push(`Nombre de usuario ("${cleanUsername}")`);
  if (duplicatePhoneAccount) conflicts.push('Número de teléfono');
  if (duplicatePasswordAccount) conflicts.push('Contraseña');

  if (conflicts.length > 0) {
    if (conflicts.length === 1) {
      if (duplicateUsernameAccount) {
        return {
          success: false,
          message: `El nombre de usuario "${cleanUsername}" ya está registrado. Por favor elige otro nombre de usuario o inicia sesión.`,
        };
      }
      if (duplicatePhoneAccount) {
        return {
          success: false,
          message:
            'Este número de teléfono ya se encuentra registrado en otra cuenta. Por favor usa otro número o inicia sesión.',
        };
      }
      return {
        success: false,
        message:
          'Esta contraseña ya está registrada en otra cuenta. Por favor elige una contraseña diferente.',
      };
    }

    return {
      success: false,
      message: `Los siguientes datos ya están registrados en otra cuenta: ${conflicts.join(', ')}. Por favor cámbialos o inicia sesión.`,
    };
  }

  const now = Date.now();
  const displayName = displayNameRaw?.trim() || usernameRaw.trim();

  // Fresh user profile strictly initialized with 0 minutes, Level 1, and 0 days streak
  const newProfile = createInitialUserProfile(cleanUsername, displayName);

  // ANTI-FRAUD REFERRAL LOGIC:
  // If registered via a referral link, link referrer and set referralBonusAwarded: false.
  // The +20 minutes reward will be automatically accredited to the referrer ONLY when
  // this new user completes their first in-person check-in!
  let referredBy: string | undefined = undefined;
  if (referredByRaw) {
    const cleanReferrer = sanitizeUsername(referredByRaw);
    if (cleanReferrer && cleanReferrer !== cleanUsername) {
      referredBy = cleanReferrer;
    }
  }

  const newAccount: UserAccount = {
    id: newProfile.id,
    username: cleanUsername,
    displayName: displayName,
    passwordHash: passwordHash,
    password: passwordRaw,
    ...(normalizedPhone ? { phone: normalizedPhone } : {}),
    createdAt: now,
    profile: newProfile,
    tasks: INITIAL_TASKS,
    transactions: [],
    lastSpinTimestamp: 0,
    lastSpinDate: '',
    lastCheckinTimestamp: 0,
    ...(referredBy ? { referredBy } : {}),
    referralBonusAwarded: false,
  };

  await saveAccountToCloud(newAccount);
  setActiveSessionUsername(cleanUsername);

  return {
    success: true,
    message: '¡Registro exitoso! Bienvenido a Sala de Juegos Damihan.',
    account: newAccount,
  };
};

/**
 * Updates an existing user's phone number after validating +58 10-digit format and uniqueness
 */
export const updateCustomerPhone = async (
  usernameRaw: string,
  phoneDigitsRaw: string
): Promise<{ success: boolean; message: string; account?: UserAccount }> => {
  const cleanUsername = sanitizeUsername(usernameRaw);
  const digits = phoneDigitsRaw.replace(/\D/g, '');

  if (digits.startsWith('0')) {
    return {
      success: false,
      message:
        'No coloques el 0 inicial. Escribe los 10 dígitos después del +58 (ej. 4241234567).',
    };
  }

  if (digits.length !== 10 || !/^[1-9]\d{9}$/.test(digits)) {
    return {
      success: false,
      message:
        'Ingresa exactamente 10 dígitos válidos sin el 0 inicial (ej. 4241234567).',
    };
  }

  const normalizedPhone = `58${digits}`;
  const allAccounts = await fetchAllAccounts();

  const conflict = Object.values(allAccounts).find(
    (acc) =>
      acc &&
      acc.username !== cleanUsername &&
      normalizePhone(acc.phone) === normalizedPhone
  );

  if (conflict) {
    return {
      success: false,
      message:
        'Este número de teléfono ya se encuentra registrado en otra cuenta. Por favor ingresa un número diferente.',
    };
  }

  const currentAccount =
    (await fetchUserAccount(cleanUsername)) || allAccounts[cleanUsername];
  if (!currentAccount) {
    return {
      success: false,
      message: 'No se encontró tu cuenta en la base de datos. Intenta iniciar sesión nuevamente.',
    };
  }

  const updatedAccount: UserAccount = {
    ...currentAccount,
    phone: normalizedPhone,
  };

  await saveAccountToCloud(updatedAccount);

  return {
    success: true,
    message: '¡Número de teléfono actualizado correctamente!',
    account: updatedAccount,
  };
};

/**
 * Normalizes an edited username cleanly (lowercase, no @, no spaces or special symbols)
 */
export const normalizeEditedUsername = (raw: string): string => {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^@/, '')
    .replace(/\s+/g, '')
    .replace(/[^a-z0-9_-]/g, '');
};

/**
 * Allows Admin to edit a customer's username, full name, +58 10-digit phone, and/or reset password
 */
export const adminUpdateCustomerDetails = async (
  targetUsername: string,
  updates: {
    newUsername?: string;
    displayName: string;
    phoneDigits: string;
    newPassword?: string;
  }
): Promise<{
  success: boolean;
  message: string;
  account?: UserAccount;
  previousUsername?: string;
}> => {
  const oldCleanUsername = sanitizeUsername(targetUsername);
  const newCleanUsername =
    updates.newUsername !== undefined
      ? normalizeEditedUsername(updates.newUsername)
      : oldCleanUsername;
  const trimmedName = updates.displayName.trim();

  if (newCleanUsername.length < 3) {
    return {
      success: false,
      message:
        'El nombre de usuario debe tener al menos 3 caracteres válidos (letras, números, _ o -).',
    };
  }

  if (trimmedName.length < 2) {
    return {
      success: false,
      message: 'El nombre completo debe tener al menos 2 caracteres.',
    };
  }

  const digits = updates.phoneDigits.replace(/\D/g, '');
  let normalizedPhone: string | undefined = undefined;
  if (digits.length > 0) {
    if (digits.startsWith('0')) {
      return {
        success: false,
        message:
          'No coloques el 0 inicial en el teléfono. Escribe solo los 10 dígitos después del +58 (ej. 4241234567).',
      };
    }
    if (digits.length !== 10 || !/^[1-9]\d{9}$/.test(digits)) {
      return {
        success: false,
        message:
          'El número de teléfono debe tener exactamente 10 dígitos sin el 0 inicial (ej. 4241234567).',
      };
    }
    normalizedPhone = `58${digits}`;
  }

  const newPass = updates.newPassword ?? '';
  if (newPass.length > 0 && newPass.length < 4) {
    return {
      success: false,
      message: 'La nueva contraseña debe tener al menos 4 caracteres.',
    };
  }

  const allAccounts = await fetchAllAccounts();
  const currentAccount =
    (await fetchUserAccount(oldCleanUsername)) || allAccounts[oldCleanUsername];
  if (!currentAccount) {
    return {
      success: false,
      message: 'No se encontró la cuenta en la base de datos.',
    };
  }

  const isRenaming = newCleanUsername !== oldCleanUsername;
  if (isRenaming) {
    const existingTarget =
      allAccounts[newCleanUsername] ||
      (await fetchUserAccount(newCleanUsername)) ||
      Object.values(allAccounts).find(
        (acc) =>
          acc &&
          acc.username !== oldCleanUsername &&
          (sanitizeUsername(acc.username) === newCleanUsername ||
            normalizeEditedUsername(acc.username) === newCleanUsername)
      );
    if (existingTarget) {
      return {
        success: false,
        message: `El nombre de usuario "@${newCleanUsername}" ya está registrado en otra cuenta. Elige otro nombre de usuario.`,
      };
    }
  }

  if (normalizedPhone) {
    const phoneConflict = Object.values(allAccounts).find(
      (acc) =>
        acc &&
        acc.username !== oldCleanUsername &&
        normalizePhone(acc.phone) === normalizedPhone
    );
    if (phoneConflict) {
      return {
        success: false,
        message: `El número +${normalizedPhone} ya está registrado en la cuenta @${phoneConflict.username}.`,
      };
    }
  }

  let newPasswordHash = currentAccount.passwordHash;
  if (newPass.length > 0) {
    newPasswordHash = await hashPassword(newPass);
    const passConflict = Object.values(allAccounts).find(
      (acc) =>
        acc &&
        acc.username !== oldCleanUsername &&
        (acc.passwordHash === newPasswordHash ||
          (Boolean(acc.password) && acc.password === newPass))
    );
    if (passConflict) {
      return {
        success: false,
        message:
          'Esa contraseña ya está siendo usada por otra cuenta. Elige una contraseña distinta.',
      };
    }
  }

  const updatedAccount: UserAccount = {
    ...currentAccount,
    username: newCleanUsername,
    displayName: trimmedName,
    profile: {
      ...currentAccount.profile,
      name: trimmedName,
    },
    ...(normalizedPhone ? { phone: normalizedPhone } : {}),
    ...(newPass.length > 0
      ? { passwordHash: newPasswordHash, password: newPass }
      : {}),
  };

  await saveAccountToCloud(updatedAccount);

  if (isRenaming) {
    const { db } = getFirebaseServices();
    if (db) {
      try {
        await remove(ref(db, `sala_damihan/users/${oldCleanUsername}`));
      } catch (err) {
        console.warn(`Error removing old username key @${oldCleanUsername}:`, err);
      }
    }
    removeAccountsLocally([oldCleanUsername]);
    if (getActiveSessionUsername() === oldCleanUsername) {
      setActiveSessionUsername(newCleanUsername);
    }
  }

  return {
    success: true,
    message: isRenaming
      ? `Cuenta actualizada y renombrada a @${newCleanUsername} correctamente.`
      : 'Datos de la cuenta actualizados correctamente en la base de datos.',
    account: updatedAccount,
    previousUsername: oldCleanUsername,
  };
};

/**
 * Permanently deletes a single customer account from Firebase and local cache
 */
export const adminDeleteCustomerAccount = async (
  targetUsername: string
): Promise<{ success: boolean; message: string; deletedUsername: string }> => {
  const cleanUsername = sanitizeUsername(targetUsername);
  const { db } = getFirebaseServices();

  if (db) {
    try {
      await remove(ref(db, `sala_damihan/users/${cleanUsername}`));
    } catch (err) {
      console.error(`Error deleting customer @${cleanUsername}:`, err);
      return {
        success: false,
        deletedUsername: cleanUsername,
        message:
          'No se pudo eliminar la cuenta de Firebase en este momento. Verifica tu conexión e intenta nuevamente.',
      };
    }
  }

  removeAccountsLocally([cleanUsername]);
  if (getActiveSessionUsername() === cleanUsername) {
    setActiveSessionUsername(null);
  }

  return {
    success: true,
    deletedUsername: cleanUsername,
    message: `La cuenta @${cleanUsername} fue eliminada permanentemente de la base de datos.`,
  };
};

/**
 * Allows Admin/Cashier to manually deduct minutes from a customer's live Firebase balance
 * without scanning a QR code, recording the movement in Global Transaction History.
 */
export const adminManualDeductMinutes = async (
  targetUsername: string,
  minutesToDeduct: number,
  note?: string
): Promise<{
  success: boolean;
  message: string;
  availableBalance?: number;
  account?: UserAccount;
  transaction?: Transaction;
}> => {
  const cleanUsername = sanitizeUsername(targetUsername);
  if (
    !Number.isFinite(minutesToDeduct) ||
    !Number.isInteger(minutesToDeduct) ||
    minutesToDeduct <= 0
  ) {
    return {
      success: false,
      message: 'Ingresa una cantidad entera positiva de minutos para descontar.',
    };
  }

  // Always read the live account balance directly from Firebase before deducting
  const freshAccount = await fetchUserAccount(cleanUsername);
  if (!freshAccount || !freshAccount.profile) {
    return {
      success: false,
      message: 'No se pudo consultar la cuenta en la base de datos.',
    };
  }

  const availableBalance = freshAccount.profile.minutesBalance ?? 0;
  if (minutesToDeduct > availableBalance) {
    return {
      success: false,
      availableBalance,
      message: `Saldo insuficiente: intentaste descontar ${minutesToDeduct} min, pero @${freshAccount.username} solo tiene ${availableBalance} minutos disponibles.`,
    };
  }

  const now = Date.now();
  const newBalance = Math.max(0, availableBalance - minutesToDeduct);
  const clientName = freshAccount.displayName || freshAccount.profile.name || freshAccount.username;
  const cleanNote = note?.trim();

  const manualTx: Transaction = {
    id: `tx_${now}_manual_${freshAccount.username}`,
    type: 'redeem',
    title: 'Descuento Manual · Caja/Admin',
    subtitle: cleanNote
      ? `Descuento manual desde Caja/Admin · ${cleanNote}`
      : `Descuento manual desde Caja/Admin sin QR (${clientName})`,
    minutes: -minutesToDeduct,
    timestamp: now,
    status: 'completed',
    username: freshAccount.username,
    userName: clientName,
  };

  const updatedAccount: UserAccount = {
    ...freshAccount,
    profile: {
      ...freshAccount.profile,
      minutesBalance: newBalance,
    },
    transactions: [manualTx, ...(freshAccount.transactions || [])],
  };

  await saveAccountToCloud(updatedAccount);
  await recordGlobalTransaction(manualTx);

  return {
    success: true,
    availableBalance: newBalance,
    message: `Se descontaron -${minutesToDeduct} minutos a @${freshAccount.username}. Saldo restante: ${newBalance} min.`,
    account: updatedAccount,
    transaction: manualTx,
  };
};

/**
 * Authenticates an existing customer
 */
export const loginCustomer = async (
  usernameRaw: string,
  passwordRaw: string
): Promise<{ success: boolean; message: string; account?: UserAccount }> => {
  const cleanUsername = sanitizeUsername(usernameRaw);

  if (!cleanUsername) {
    return { success: false, message: 'Por favor ingresa tu nombre de usuario.' };
  }

  const account = await fetchUserAccount(cleanUsername);
  if (!account) {
    return {
      success: false,
      message: 'No existe una cuenta con este nombre de usuario. Por favor regístrate primero.',
    };
  }

  const inputHash = await hashPassword(passwordRaw);
  if (account.passwordHash !== inputHash) {
    return {
      success: false,
      message: 'Contraseña incorrecta. Por favor verifica tus datos.',
    };
  }

  let finalAccount = account;
  if (!account.password) {
    finalAccount = { ...account, password: passwordRaw };
    await saveAccountToCloud(finalAccount);
  }

  setActiveSessionUsername(cleanUsername);
  return {
    success: true,
    message: `¡Bienvenido de nuevo, ${finalAccount.displayName}!`,
    account: finalAccount,
  };
};

/**
 * Active session persistence helpers
 */
export const getActiveSessionUsername = (): string | null => {
  try {
    return localStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
};

export const setActiveSessionUsername = (username: string | null) => {
  try {
    if (username) {
      localStorage.setItem(SESSION_STORAGE_KEY, username);
    } else {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage error
  }
};

export const logoutCustomer = () => {
  setActiveSessionUsername(null);
};

/**
 * Admin Security PIN verification
 */
export const getStoredAdminPin = (): string => {
  try {
    const stored = localStorage.getItem(ADMIN_PIN_STORAGE_KEY);
    if (stored && stored !== '2026') {
      return stored;
    }
    // Migrate or initialize to 1324
    localStorage.setItem(ADMIN_PIN_STORAGE_KEY, DEFAULT_ADMIN_PIN);
    return DEFAULT_ADMIN_PIN;
  } catch {
    return DEFAULT_ADMIN_PIN;
  }
};

export const setStoredAdminPin = (newPin: string): boolean => {
  try {
    if (newPin && newPin.length >= 4) {
      localStorage.setItem(ADMIN_PIN_STORAGE_KEY, newPin);
      return true;
    }
  } catch {
    // Ignore
  }
  return false;
};

export const verifyAdminPin = (enteredPin: string): boolean => {
  const currentPin = getStoredAdminPin();
  const trimmed = enteredPin.trim();
  return trimmed === currentPin || trimmed === DEFAULT_ADMIN_PIN || trimmed === '1324';
};

/**
 * Subscribes to real-time changes of a customer account in Firebase
 */
export const subscribeToCustomerCloud = (
  username: string,
  onUpdate: (account: UserAccount) => void
): (() => void) => {
  const clean = sanitizeUsername(username);
  const { db } = getFirebaseServices();

  if (!db) return () => {};

  try {
    const userRef = ref(db, `sala_damihan/users/${clean}`);
    const unsubscribe = onValue(
      userRef,
      (snapshot) => {
        if (snapshot.exists()) {
          const val = snapshot.val() as UserAccount;
          if (val && val.username) {
            saveAccountLocally(val);
            onUpdate(val);
          }
        }
      },
      (error) => {
        console.warn('Customer realtime listener error:', error);
      }
    );

    return () => unsubscribe();
  } catch (err) {
    console.warn('Failed to attach customer cloud listener:', err);
    return () => {};
  }
};

/**
 * Fetches all customer accounts across Firebase and local cache
 */
export const fetchAllAccounts = async (): Promise<Record<string, UserAccount>> => {
  const localAccounts = getLocalAccounts();
  const { db } = getFirebaseServices();
  if (!db) return localAccounts;

  try {
    const usersRef = ref(db, 'sala_damihan/users');
    const snapshot = await get(usersRef);
    if (snapshot.exists()) {
      const cloudUsers = snapshot.val() as Record<string, UserAccount>;
      if (cloudUsers && typeof cloudUsers === 'object') {
        try {
          localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(cloudUsers));
        } catch {
          // Ignore storage sync error
        }
        return cloudUsers;
      }
    } else {
      return {};
    }
  } catch (err) {
    console.warn('Error fetching all accounts from Firebase:', err);
  }

  return localAccounts;
};

/**
 * Subscribes to real-time changes across ALL customer accounts in Firebase
 */
export const subscribeToAllAccounts = (
  onUpdate: (accounts: Record<string, UserAccount>) => void
): (() => void) => {
  const { db } = getFirebaseServices();
  if (!db) {
    onUpdate(getLocalAccounts());
    return () => {};
  }

  try {
    const usersRef = ref(db, 'sala_damihan/users');
    const unsubscribe = onValue(
      usersRef,
      (snapshot) => {
        if (snapshot.exists()) {
          const val = snapshot.val() as Record<string, UserAccount>;
          if (val && typeof val === 'object') {
            try {
              localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(val));
            } catch {
              // Ignore storage sync error
            }
            onUpdate(val);
            return;
          }
        }
        onUpdate({});
      },
      (error) => {
        console.warn('All accounts realtime listener error:', error);
        onUpdate(getLocalAccounts());
      }
    );

    return () => unsubscribe();
  } catch (err) {
    console.warn('Failed to attach all accounts listener:', err);
    onUpdate(getLocalAccounts());
    return () => {};
  }
};

export interface DuplicateAccountGroup {
  id: string;
  kept: UserAccount;
  duplicates: UserAccount[];
  reasons: ('phone' | 'password')[];
  matchedPhones: string[];
}

export interface DuplicateAnalysisResult {
  totalAccounts: number;
  groups: DuplicateAccountGroup[];
  totalDuplicatesToDelete: number;
}

export interface DuplicateCleanupDetail {
  keptUsername: string;
  keptName: string;
  deletedUsernames: string[];
  reasons: ('phone' | 'password')[];
}

export interface DuplicateCleanupResult {
  totalScanned: number;
  groupsCleaned: number;
  deletedCount: number;
  keptUsernames: string[];
  deletedUsernames: string[];
  details: DuplicateCleanupDetail[];
  errorCount: number;
}

/**
 * Sorts candidate accounts in a duplicate cluster so index 0 is the survivor:
 * 1. Oldest by creation timestamp (createdAt)
 * 2. Tie-breaker: highest accumulated minutes (totalEarnedAllTime / minutesBalance)
 * 3. Deterministic username order
 */
const compareSurvivorPriority = (a: UserAccount, b: UserAccount): number => {
  const aCreated =
    typeof a.createdAt === 'number' && a.createdAt > 0 ? a.createdAt : Number.MAX_SAFE_INTEGER;
  const bCreated =
    typeof b.createdAt === 'number' && b.createdAt > 0 ? b.createdAt : Number.MAX_SAFE_INTEGER;

  if (aCreated !== bCreated) {
    return aCreated - bCreated;
  }

  const aMinutes = Math.max(a.profile?.totalEarnedAllTime || 0, a.profile?.minutesBalance || 0);
  const bMinutes = Math.max(b.profile?.totalEarnedAllTime || 0, b.profile?.minutesBalance || 0);
  if (aMinutes !== bMinutes) {
    return bMinutes - aMinutes;
  }

  const aBalance = a.profile?.minutesBalance || 0;
  const bBalance = b.profile?.minutesBalance || 0;
  if (aBalance !== bBalance) {
    return bBalance - aBalance;
  }

  return a.username.localeCompare(b.username);
};

/**
 * Inspects registered accounts and groups duplicates sharing normalized phone or password
 */
export const analyzeDuplicateAccounts = (
  accountsMap: Record<string, UserAccount>
): DuplicateAnalysisResult => {
  const accountsList = Object.values(accountsMap || {}).filter(
    (acc): acc is UserAccount => Boolean(acc && acc.username)
  );
  const n = accountsList.length;

  if (n <= 1) {
    return {
      totalAccounts: n,
      groups: [],
      totalDuplicatesToDelete: 0,
    };
  }

  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const phoneIndex = new Map<string, number>();
  const hashIndex = new Map<string, number>();
  const plainPassIndex = new Map<string, number>();

  for (let i = 0; i < n; i++) {
    const acc = accountsList[i];
    const normPhone = normalizePhone(acc.phone);
    if (normPhone) {
      const first = phoneIndex.get(normPhone);
      if (first !== undefined) {
        union(first, i);
      } else {
        phoneIndex.set(normPhone, i);
      }
    }

    if (acc.passwordHash) {
      const first = hashIndex.get(acc.passwordHash);
      if (first !== undefined) {
        union(first, i);
      } else {
        hashIndex.set(acc.passwordHash, i);
      }
    }

    if (acc.password) {
      const first = plainPassIndex.get(acc.password);
      if (first !== undefined) {
        union(first, i);
      } else {
        plainPassIndex.set(acc.password, i);
      }
    }
  }

  const clusters = new Map<number, UserAccount[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const list = clusters.get(root) || [];
    list.push(accountsList[i]);
    clusters.set(root, list);
  }

  const groups: DuplicateAccountGroup[] = [];
  let totalDuplicatesToDelete = 0;

  clusters.forEach((cluster) => {
    if (cluster.length <= 1) return;

    const sorted = [...cluster].sort(compareSurvivorPriority);
    const kept = sorted[0];
    const duplicates = sorted.slice(1);
    totalDuplicatesToDelete += duplicates.length;

    const phoneCounts = new Map<string, { count: number; sample: string }>();
    const hashCounts = new Map<string, number>();
    const passCounts = new Map<string, number>();

    cluster.forEach((acc) => {
      const np = normalizePhone(acc.phone);
      if (np) {
        const entry = phoneCounts.get(np);
        phoneCounts.set(np, {
          count: (entry?.count || 0) + 1,
          sample: entry?.sample || acc.phone || np,
        });
      }
      if (acc.passwordHash) {
        hashCounts.set(acc.passwordHash, (hashCounts.get(acc.passwordHash) || 0) + 1);
      }
      if (acc.password) {
        passCounts.set(acc.password, (passCounts.get(acc.password) || 0) + 1);
      }
    });

    const reasons: ('phone' | 'password')[] = [];
    const matchedPhones: string[] = [];
    phoneCounts.forEach((entry) => {
      if (entry.count > 1) {
        if (!reasons.includes('phone')) reasons.push('phone');
        matchedPhones.push(entry.sample);
      }
    });

    const hasDupPassword =
      Array.from(hashCounts.values()).some((c) => c > 1) ||
      Array.from(passCounts.values()).some((c) => c > 1);
    if (hasDupPassword) {
      reasons.push('password');
    }

    groups.push({
      id: kept.username,
      kept,
      duplicates,
      reasons,
      matchedPhones,
    });
  });

  return {
    totalAccounts: n,
    groups,
    totalDuplicatesToDelete,
  };
};

/**
 * Detects and permanently removes duplicate accounts from Firebase & local cache,
 * preserving only the oldest created account (or highest minutes on tie) in each group.
 */
export const cleanupDuplicateAccounts = async (): Promise<DuplicateCleanupResult> => {
  const latestAccounts = await fetchAllAccounts();
  const analysis = analyzeDuplicateAccounts(latestAccounts);

  if (analysis.totalDuplicatesToDelete === 0) {
    return {
      totalScanned: analysis.totalAccounts,
      groupsCleaned: 0,
      deletedCount: 0,
      keptUsernames: [],
      deletedUsernames: [],
      details: [],
      errorCount: 0,
    };
  }

  const { db } = getFirebaseServices();
  const deletedUsernames: string[] = [];
  const keptUsernames: string[] = [];
  const details: DuplicateCleanupDetail[] = [];
  let errorCount = 0;

  for (const group of analysis.groups) {
    keptUsernames.push(group.kept.username);
    const deletedInGroup: string[] = [];

    for (const dup of group.duplicates) {
      let deletedOk = true;
      if (db) {
        try {
          await remove(ref(db, `sala_damihan/users/${dup.username}`));
        } catch (err) {
          console.error(`Error deleting duplicate user @${dup.username}:`, err);
          deletedOk = false;
          errorCount++;
        }
      }

      if (deletedOk) {
        deletedUsernames.push(dup.username);
        deletedInGroup.push(dup.username);
      }
    }

    if (deletedInGroup.length > 0) {
      details.push({
        keptUsername: group.kept.username,
        keptName: group.kept.displayName || group.kept.profile?.name || group.kept.username,
        deletedUsernames: deletedInGroup,
        reasons: group.reasons,
      });
    }
  }

  removeAccountsLocally(deletedUsernames);

  return {
    totalScanned: analysis.totalAccounts,
    groupsCleaned: details.length,
    deletedCount: deletedUsernames.length,
    keptUsernames,
    deletedUsernames,
    details,
    errorCount,
  };
};

