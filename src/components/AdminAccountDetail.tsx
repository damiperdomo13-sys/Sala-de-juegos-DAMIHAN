import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  User,
  KeyRound,
  Eye,
  EyeOff,
  Copy,
  Check,
  Phone,
  MessageCircle,
  Trophy,
  Calendar,
  Pencil,
  Save,
  X,
  AlertCircle,
  CheckCircle2,
  MinusCircle,
  ShieldAlert,
  Sparkles,
  Clock,
  Trash2,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { UserAccount, Transaction } from '../types';
import {
  extractValidVe10Digits,
  normalizePhone,
  normalizeEditedUsername,
  adminUpdateCustomerDetails,
  adminDeleteCustomerAccount,
  adminManualDeductMinutes,
} from '../utils/auth';
import { soundEffects } from '../utils/audio';

interface AdminAccountDetailProps {
  account: UserAccount;
  onBack: () => void;
  onAccountUpdated?: (
    updatedAccount: UserAccount,
    newTx?: Transaction,
    previousUsername?: string
  ) => void;
  onAccountDeleted?: (deletedUsername: string, deletedName: string) => void;
  onRefreshAccounts?: () => Promise<void> | void;
}

export const AdminAccountDetail: React.FC<AdminAccountDetailProps> = ({
  account,
  onBack,
  onAccountUpdated,
  onAccountDeleted,
  onRefreshAccounts,
}) => {
  const fullName = account.displayName || account.profile?.name || account.username;
  const currentMinutes = account.profile?.minutesBalance ?? 0;
  const totalHistorical = account.profile?.totalEarnedAllTime ?? 0;
  const phoneRaw = account.phone?.trim() || '';
  const validVe10 = extractValidVe10Digits(phoneRaw);
  const waPhoneDigits = validVe10 ? `58${validVe10}` : normalizePhone(phoneRaw);
  const displayPhone = validVe10 ? `+58 ${validVe10}` : phoneRaw;

  const [showPassword, setShowPassword] = useState(true);
  const [copiedPass, setCopiedPass] = useState(false);

  // Quick edit / reset password state
  const [isEditing, setIsEditing] = useState(false);
  const [editUsername, setEditUsername] = useState(account.username);
  const [editName, setEditName] = useState(fullName);
  const [editPhoneDigits, setEditPhoneDigits] = useState(validVe10 || '');
  const [editNewPassword, setEditNewPassword] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSuccess, setEditSuccess] = useState<string | null>(null);

  // Manual time deduction state
  const [deductInput, setDeductInput] = useState<string>('');
  const [deductNote, setDeductNote] = useState<string>('');
  const [deductError, setDeductError] = useState<string | null>(null);
  const [deductSuccess, setDeductSuccess] = useState<string | null>(null);
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [isProcessingDeduct, setIsProcessingDeduct] = useState(false);

  // Account deletion state
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Sync edit fields when switching selected account or receiving fresh data
  useEffect(() => {
    setEditUsername(account.username);
    setEditName(account.displayName || account.profile?.name || account.username);
    setEditPhoneDigits(extractValidVe10Digits(account.phone) || '');
    setEditNewPassword('');
  }, [account.username, account.displayName, account.phone, account.profile?.name]);

  const parsedDeductAmount = parseInt(deductInput, 10);
  const isDeductAmountValid =
    !Number.isNaN(parsedDeductAmount) && parsedDeductAmount > 0;

  const handleCopyPassword = () => {
    if (!account.password) return;
    navigator.clipboard?.writeText(account.password);
    soundEffects.playTick(1.1);
    setCopiedPass(true);
    setTimeout(() => setCopiedPass(false), 1800);
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditError(null);
    setEditSuccess(null);

    const normalizedUsername = normalizeEditedUsername(editUsername);
    if (normalizedUsername.length < 3) {
      soundEffects.playError();
      setEditError(
        'El nombre de usuario debe tener al menos 3 caracteres válidos (letras, números, _ o -).'
      );
      return;
    }

    if (editPhoneDigits.length > 0 && editPhoneDigits.startsWith('0')) {
      soundEffects.playError();
      setEditError(
        'No coloques el 0 inicial. Escribe solo los 10 dígitos después del +58 (ej. 4241234567).'
      );
      return;
    }

    if (editPhoneDigits.length > 0 && editPhoneDigits.length !== 10) {
      soundEffects.playError();
      setEditError(
        'El teléfono debe tener exactamente 10 dígitos sin el 0 inicial (ej. 4241234567).'
      );
      return;
    }

    setIsSavingEdit(true);
    try {
      const res = await adminUpdateCustomerDetails(account.username, {
        newUsername: normalizedUsername,
        displayName: editName,
        phoneDigits: editPhoneDigits,
        newPassword: editNewPassword.trim() || undefined,
      });

      if (res.success && res.account) {
        soundEffects.playWin();
        setEditSuccess(res.message);
        setEditUsername(res.account.username);
        setEditNewPassword('');
        setIsEditing(false);
        onAccountUpdated?.(res.account, undefined, res.previousUsername);
        await onRefreshAccounts?.();
      } else {
        soundEffects.playError();
        setEditError(res.message);
      }
    } catch (err) {
      console.error('Error updating customer details:', err);
      soundEffects.playError();
      setEditError('Error al guardar los cambios en Firebase. Intenta de nuevo.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (isDeletingAccount) return;
    setIsDeletingAccount(true);
    setDeleteError(null);
    try {
      const res = await adminDeleteCustomerAccount(account.username);
      if (res.success) {
        soundEffects.playTick(0.9);
        setIsDeleteModalOpen(false);
        onAccountDeleted?.(res.deletedUsername, fullName);
        await onRefreshAccounts?.();
      } else {
        soundEffects.playError();
        setDeleteError(res.message);
      }
    } catch (err) {
      console.error('Error deleting customer account:', err);
      soundEffects.playError();
      setDeleteError('Ocurrió un error al eliminar la cuenta de la base de datos.');
    } finally {
      setIsDeletingAccount(false);
    }
  };

  const handleRequestManualDeduct = (e: React.FormEvent) => {
    e.preventDefault();
    setDeductError(null);
    setDeductSuccess(null);

    if (!isDeductAmountValid) {
      soundEffects.playError();
      setDeductError('Ingresa una cantidad válida de minutos mayor a 0.');
      return;
    }

    if (currentMinutes <= 0) {
      soundEffects.playError();
      setDeductError('Este cliente tiene 0 minutos disponibles para descontar.');
      return;
    }

    if (parsedDeductAmount > currentMinutes) {
      soundEffects.playError();
      setDeductError(
        `No puedes descontar ${parsedDeductAmount} min porque el cliente solo tiene ${currentMinutes} minutos disponibles.`
      );
      return;
    }

    soundEffects.playTick(1.1);
    setIsConfirmModalOpen(true);
  };

  const handleConfirmManualDeduct = async () => {
    if (isProcessingDeduct || !isDeductAmountValid) return;
    setIsProcessingDeduct(true);
    setDeductError(null);

    try {
      const res = await adminManualDeductMinutes(
        account.username,
        parsedDeductAmount,
        deductNote
      );

      if (res.success && res.account) {
        soundEffects.playWin();
        try {
          confetti({
            particleCount: 65,
            spread: 60,
            origin: { y: 0.65 },
            colors: ['#10b981', '#06b6d4'],
          });
        } catch {
          // Ignore confetti errors
        }
        setDeductSuccess(res.message);
        setDeductInput('');
        setDeductNote('');
        setIsConfirmModalOpen(false);
        onAccountUpdated?.(res.account, res.transaction);
        await onRefreshAccounts?.();
      } else {
        soundEffects.playError();
        setDeductError(res.message);
        setIsConfirmModalOpen(false);
        await onRefreshAccounts?.();
      }
    } catch (err) {
      console.error('Error applying manual deduction:', err);
      soundEffects.playError();
      setDeductError('Ocurrió un error al descontar los minutos en Firebase.');
      setIsConfirmModalOpen(false);
    } finally {
      setIsProcessingDeduct(false);
    }
  };

  const createdDateStr = account.createdAt
    ? new Date(account.createdAt).toLocaleString('es-ES', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Sin fecha registrada';

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Top Bar: Back to List */}
      <div className="bg-[#0b101b] rounded-2xl p-4 sm:p-5 border border-slate-800 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            soundEffects.playTick(1.0);
            onBack();
          }}
          className="py-2 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-cyan-300 font-bold text-xs inline-flex items-center gap-2 transition-all cursor-pointer self-start"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Volver a Cuentas y Clientes</span>
        </button>

        <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
          <span>Ficha Individual ·</span>
          <span className="text-cyan-400 font-bold">@{account.username}</span>
        </div>
      </div>

      {/* Customer Identity & Balance Hero Card */}
      <div className="bg-[#0b101b] rounded-2xl p-5 sm:p-6 border border-emerald-500/30 shadow-xl space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500/25 to-cyan-500/25 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
              <User className="w-7 h-7" />
            </div>
            <div className="min-w-0">
              <h3 className="text-lg sm:text-xl font-black text-white truncate">
                {fullName}
              </h3>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                <span className="text-xs font-mono font-bold text-cyan-400">
                  @{account.username}
                </span>
                {account.profile?.level && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-slate-300">
                    {account.profile.level}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="bg-emerald-950/50 border border-emerald-500/50 rounded-2xl px-4 py-3 text-left sm:text-right shrink-0">
            <span className="text-[10px] text-emerald-300/80 uppercase font-bold tracking-wider block">
              Minutos disponibles sin canjear
            </span>
            <span className="text-2xl sm:text-3xl font-black font-mono text-emerald-400 leading-tight block">
              {currentMinutes} min
            </span>
          </div>
        </div>

        {/* Full Account Info Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {/* Password */}
          <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <KeyRound className="w-4 h-4 text-amber-400 shrink-0" />
              <div className="min-w-0">
                <span className="text-[10px] text-slate-400 uppercase font-semibold block">
                  Contraseña
                </span>
                {account.password ? (
                  <span className="font-mono font-bold text-white text-sm select-all block truncate">
                    {showPassword ? account.password : '••••••••'}
                  </span>
                ) : (
                  <span className="text-slate-500 italic">Pendiente de próximo login</span>
                )}
              </div>
            </div>

            {account.password && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  title={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={handleCopyPassword}
                  title="Copiar contraseña"
                  className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-emerald-400 border border-slate-800 cursor-pointer"
                >
                  {copiedPass ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Phone & WhatsApp */}
          <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Phone className="w-4 h-4 text-cyan-400 shrink-0" />
              <div className="min-w-0">
                <span className="text-[10px] text-slate-400 uppercase font-semibold block">
                  Teléfono / WhatsApp
                </span>
                {phoneRaw ? (
                  <span className="font-mono font-bold text-slate-100 text-sm select-all block truncate">
                    {displayPhone}
                  </span>
                ) : (
                  <span className="text-slate-500 italic">Sin teléfono registrado</span>
                )}
              </div>
            </div>

            {waPhoneDigits.length >= 10 && (
              <a
                href={`https://wa.me/${waPhoneDigits}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => soundEffects.playTick(1.1)}
                title={`Abrir WhatsApp (+${waPhoneDigits})`}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors shadow-sm"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp</span>
              </a>
            )}
          </div>

          {/* Total Historical */}
          <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 flex items-center gap-2.5">
            <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <span className="text-[10px] text-slate-400 uppercase font-semibold block">
                Total histórico acumulado
              </span>
              <span className="font-mono font-black text-white text-sm">
                {totalHistorical} minutos
              </span>
            </div>
          </div>

          {/* Creation Date */}
          <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 flex items-center gap-2.5">
            <Calendar className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <span className="text-[10px] text-slate-400 uppercase font-semibold block">
                Fecha de creación de la cuenta
              </span>
              <span className="font-mono font-semibold text-slate-200 text-sm">
                {createdDateStr}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Account Management (Edit Data & Reset Password) */}
      <div className="bg-[#0b101b] rounded-2xl p-5 sm:p-6 border border-slate-800 shadow-lg space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="font-extrabold text-white text-sm sm:text-base flex items-center gap-2">
              <Pencil className="w-4 h-4 text-cyan-400" />
              <span>Gestión Rápida de Cuenta</span>
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              Edita el nombre, actualiza el teléfono +58 o restablece la contraseña del cliente.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              soundEffects.playTick(1.0);
              setIsEditing(!isEditing);
              setEditError(null);
              setEditSuccess(null);
            }}
            className={`py-2 px-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer border self-start sm:self-auto ${
              isEditing
                ? 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                : 'bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-500/40 text-cyan-300'
            }`}
          >
            {isEditing ? (
              <>
                <X className="w-3.5 h-3.5" />
                <span>Cancelar Edición</span>
              </>
            ) : (
              <>
                <Pencil className="w-3.5 h-3.5" />
                <span>Editar Datos / Restablecer Clave</span>
              </>
            )}
          </button>
        </div>

        {editSuccess && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-emerald-950/50 border border-emerald-500/50 text-emerald-300 text-xs">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>{editSuccess}</span>
          </div>
        )}

        {isEditing && (
          <form onSubmit={handleSaveDetails} className="space-y-3.5 pt-2 border-t border-slate-800/80">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1">
                  Nombre Completo
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1">
                  Nombre de Usuario (@usuario)
                </label>
                <div className="flex items-stretch bg-slate-950 border border-slate-800 rounded-xl overflow-hidden focus-within:border-cyan-400">
                  <span className="px-3 py-2.5 bg-slate-900 border-r border-slate-800 text-xs font-mono font-black text-cyan-400 flex items-center select-none shrink-0">
                    @
                  </span>
                  <input
                    type="text"
                    required
                    autoCapitalize="none"
                    placeholder="usuario_jugador"
                    value={editUsername}
                    onChange={(e) => setEditUsername(normalizeEditedUsername(e.target.value))}
                    className="w-full bg-transparent px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none font-mono"
                  />
                </div>
                <p className="text-[10px] text-slate-400 mt-1">
                  Solo minúsculas, números, guiones o guion bajo (sin espacios). Debe ser único.
                </p>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1">
                  Teléfono / WhatsApp (+58 fijo, 10 dígitos)
                </label>
                <div className="flex items-stretch bg-slate-950 border border-slate-800 rounded-xl overflow-hidden focus-within:border-cyan-400">
                  <span className="px-3 py-2.5 bg-slate-900 border-r border-slate-800 text-xs font-mono font-black text-emerald-400 flex items-center select-none shrink-0">
                    +58
                  </span>
                  <input
                    type="tel"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={10}
                    placeholder="4241234567"
                    value={editPhoneDigits}
                    onChange={(e) =>
                      setEditPhoneDigits(e.target.value.replace(/\D/g, '').slice(0, 10))
                    }
                    className="w-full bg-transparent px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none font-mono"
                  />
                  <span className="pr-3 flex items-center text-[10px] font-mono text-slate-500 shrink-0">
                    {editPhoneDigits.length}/10
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 mt-1">
                  Escribe solo los 10 dígitos sin colocar el 0 inicial (ej. 4241234567).
                </p>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1">
                Nueva Contraseña <span className="text-slate-500 font-normal">(dejar vacío para conservar la actual)</span>
              </label>
              <input
                type="text"
                placeholder="Mínimo 4 caracteres si deseas cambiarla"
                value={editNewPassword}
                onChange={(e) => setEditNewPassword(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 font-mono"
              />
            </div>

            {editError && (
              <div className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-950/50 border border-rose-500/50 text-rose-300 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                <span>{editError}</span>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isSavingEdit}
                className="py-2.5 px-5 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 text-slate-950 font-black text-xs flex items-center gap-2 shadow-lg hover:brightness-110 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{isSavingEdit ? 'GUARDANDO...' : 'GUARDAR CAMBIOS'}</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Manual Time Deduction Section (No QR needed) */}
      <div className="bg-[#0b101b] rounded-2xl p-5 sm:p-6 border border-amber-500/35 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="font-extrabold text-white text-sm sm:text-base flex items-center gap-2">
              <MinusCircle className="w-5 h-5 text-amber-400" />
              <span>Descuento Manual de Tiempo (Sin QR)</span>
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              Descuenta minutos directamente de la cuenta del cliente desde Caja/Admin sin necesidad de escanear un código QR.
            </p>
          </div>
          <div className="text-xs font-mono bg-slate-900 border border-slate-800 px-3 py-1.5 rounded-xl self-start sm:self-auto">
            Saldo actual: <strong className="text-emerald-400">{currentMinutes} min</strong>
          </div>
        </div>

        {/* Quick Preset Chips */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-slate-400 font-medium mr-1">Selección rápida:</span>
          {[5, 10, 15, 30, 60].map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={currentMinutes < preset}
              onClick={() => {
                soundEffects.playTick(1.05);
                setDeductInput(String(preset));
                setDeductError(null);
                setDeductSuccess(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold border transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                deductInput === String(preset)
                  ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-sm'
                  : 'bg-slate-900 hover:bg-slate-800 text-slate-200 border-slate-700'
              }`}
            >
              -{preset}m
            </button>
          ))}
          {currentMinutes > 0 && (
            <button
              type="button"
              onClick={() => {
                soundEffects.playTick(1.1);
                setDeductInput(String(currentMinutes));
                setDeductError(null);
                setDeductSuccess(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold border transition-all cursor-pointer ${
                deductInput === String(currentMinutes)
                  ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-sm'
                  : 'bg-slate-900 hover:bg-slate-800 text-amber-300 border-amber-800/60'
              }`}
            >
              Todo ({currentMinutes}m)
            </button>
          )}
        </div>

        <form onSubmit={handleRequestManualDeduct} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1">
                Minutos a descontar
              </label>
              <div className="relative">
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, currentMinutes)}
                  step={1}
                  placeholder={`Máximo ${currentMinutes} min`}
                  value={deductInput}
                  onChange={(e) => {
                    setDeductInput(e.target.value);
                    setDeductError(null);
                    setDeductSuccess(null);
                  }}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-3.5 pr-12 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-amber-400"
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-500">
                  min
                </span>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1">
                Motivo o consola <span className="text-slate-500 font-normal">(opcional)</span>
              </label>
              <input
                type="text"
                placeholder="Ej: Turno PS4 / Simulador"
                value={deductNote}
                onChange={(e) => setDeductNote(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
              />
            </div>
          </div>

          {deductError && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-950/60 border border-rose-500/50 text-rose-300 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
              <span>{deductError}</span>
            </div>
          )}

          {deductSuccess && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-emerald-950/50 border border-emerald-500/50 text-emerald-300 text-xs">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
              <span>{deductSuccess}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={currentMinutes <= 0 || isProcessingDeduct}
            className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 hover:brightness-110 active:scale-[0.99] text-slate-950 font-black text-xs tracking-wide shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Clock className="w-4 h-4" />
            <span>
              {isDeductAmountValid
                ? `DESCONTAR ${parsedDeductAmount} MINUTOS DE FORMA MANUAL`
                : 'APLICAR DESCUENTO MANUAL DE TIEMPO'}
            </span>
          </button>
        </form>
      </div>

      {/* Danger Zone: Delete Account Manually */}
      <div className="bg-rose-950/20 rounded-2xl p-5 sm:p-6 border border-rose-500/35 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h4 className="font-extrabold text-rose-300 text-sm sm:text-base flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400" />
            <span>Zona de Acciones Delicadas</span>
          </h4>
          <p className="text-xs text-slate-400 mt-0.5">
            Elimina permanentemente esta cuenta de cliente y sus datos de la base de datos. Esta acción no se puede deshacer.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            soundEffects.playTick(0.95);
            setDeleteError(null);
            setIsDeleteModalOpen(true);
          }}
          className="py-2.5 px-4 rounded-xl bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/60 font-black text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shrink-0 shadow-sm"
        >
          <Trash2 className="w-4 h-4" />
          <span>Eliminar cuenta</span>
        </button>
      </div>

      {/* Confirmation Modal for Manual Time Deduction */}
      {isConfirmModalOpen && isDeductAmountValid && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
          <div className="bg-[#0b101b] border border-amber-500/50 rounded-3xl p-5 sm:p-6 max-w-md w-full shadow-2xl relative">
            <button
              type="button"
              onClick={() => !isProcessingDeduct && setIsConfirmModalOpen(false)}
              disabled={isProcessingDeduct}
              className="absolute top-4 right-4 w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center mx-auto mb-3 text-amber-400">
              <ShieldAlert className="w-6 h-6" />
            </div>

            <h4 className="text-base sm:text-lg font-black text-white text-center">
              Confirmar Descuento Manual
            </h4>
            <p className="text-xs text-slate-300 text-center mt-1">
              Esta acción descontará minutos inmediatamente en Firebase y quedará registrada en el Historial Global como descuento desde Caja/Admin.
            </p>

            <div className="my-4 bg-slate-950 border border-slate-800 rounded-2xl p-3.5 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Cliente:</span>
                <span className="font-bold text-white text-right">
                  {fullName} <span className="font-mono text-cyan-400">@{account.username}</span>
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Saldo actual:</span>
                <span className="font-mono font-bold text-slate-200">{currentMinutes} min</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Descuento manual:</span>
                <span className="font-mono font-black text-rose-400">-{parsedDeductAmount} min</span>
              </div>
              <div className="flex justify-between gap-2 pt-2 border-t border-slate-800">
                <span className="text-slate-300 font-semibold">Saldo restante:</span>
                <span className="font-mono font-black text-emerald-400">
                  {Math.max(0, currentMinutes - parsedDeductAmount)} min
                </span>
              </div>
              {deductNote.trim() && (
                <div className="flex justify-between gap-2 pt-1 text-[11px]">
                  <span className="text-slate-400">Motivo:</span>
                  <span className="text-amber-300 font-medium text-right">{deductNote.trim()}</span>
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => setIsConfirmModalOpen(false)}
                disabled={isProcessingDeduct}
                className="flex-1 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmManualDeduct}
                disabled={isProcessingDeduct}
                className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:brightness-110 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 shadow-lg cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4" />
                <span>{isProcessingDeduct ? 'APLICANDO...' : 'CONFIRMAR DESCUENTO'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Permanent Account Deletion */}
      {isDeleteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
          <div className="bg-[#0b101b] border border-rose-500/50 rounded-3xl p-5 sm:p-6 max-w-md w-full shadow-2xl relative">
            <button
              type="button"
              onClick={() => !isDeletingAccount && setIsDeleteModalOpen(false)}
              disabled={isDeletingAccount}
              className="absolute top-4 right-4 w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center mx-auto mb-3 text-rose-400">
              <Trash2 className="w-6 h-6" />
            </div>

            <h4 className="text-base sm:text-lg font-black text-white text-center">
              ¿Eliminar Cuenta Permanentemente?
            </h4>
            <p className="text-xs text-rose-200/90 text-center mt-1.5 leading-relaxed">
              Esta es una <strong>acción permanente e irreversible</strong>. Se borrará por completo el registro del cliente en la base de datos.
            </p>

            <div className="my-4 bg-slate-950 border border-rose-900/50 rounded-2xl p-3.5 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Nombre completo:</span>
                <span className="font-bold text-white text-right">{fullName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Nombre de usuario:</span>
                <span className="font-mono font-bold text-rose-300">@{account.username}</span>
              </div>
              <div className="flex justify-between gap-2 pt-2 border-t border-slate-800">
                <span className="text-slate-400">Saldo actual que se perderá:</span>
                <span className="font-mono font-bold text-amber-300">{currentMinutes} min</span>
              </div>
            </div>

            {deleteError && (
              <div className="mb-3 flex items-start gap-2 p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/50 text-rose-300 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                <span>{deleteError}</span>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => setIsDeleteModalOpen(false)}
                disabled={isDeletingAccount}
                className="flex-1 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteAccount}
                disabled={isDeletingAccount}
                className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-rose-600 to-red-500 hover:brightness-110 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-rose-500/25 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                <span>{isDeletingAccount ? 'ELIMINANDO...' : 'SÍ, ELIMINAR CUENTA'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
