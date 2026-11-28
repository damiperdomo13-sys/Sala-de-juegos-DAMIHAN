import React, { useState } from 'react';
import { Phone, AlertCircle, CheckCircle2, ShieldAlert, LogOut } from 'lucide-react';
import { UserAccount } from '../types';
import { updateCustomerPhone } from '../utils/auth';
import { soundEffects } from '../utils/audio';

interface PhoneUpdateModalProps {
  isOpen: boolean;
  account: UserAccount | null;
  onPhoneUpdated: (updatedAccount: UserAccount) => void;
  onLogout: () => void;
}

export const PhoneUpdateModal: React.FC<PhoneUpdateModalProps> = ({
  isOpen,
  account,
  onPhoneUpdated,
  onLogout,
}) => {
  const [phoneDigits, setPhoneDigits] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!isOpen || !account) return null;

  const currentPhoneText = account.phone?.trim();

  const handleDigitsChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = e.target.value.replace(/\D/g, '').slice(0, 10);
    setPhoneDigits(cleaned);
    if (error) setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (phoneDigits.startsWith('0')) {
      soundEffects.playError();
      setError('No coloques el 0 inicial. Escribe los 10 dígitos después del +58 (ej. 4241234567).');
      return;
    }

    if (phoneDigits.length !== 10) {
      soundEffects.playError();
      setError('Debes ingresar exactamente 10 dígitos sin el 0 inicial (ej. 4241234567).');
      return;
    }

    setLoading(true);
    try {
      const res = await updateCustomerPhone(account.username, phoneDigits);
      if (res.success && res.account) {
        soundEffects.playWin();
        setSuccessMsg(res.message);
        setTimeout(() => {
          setPhoneDigits('');
          setSuccessMsg(null);
          onPhoneUpdated(res.account!);
        }, 550);
      } else {
        soundEffects.playError();
        setError(res.message);
      }
    } catch (err) {
      console.error('Error updating phone number:', err);
      soundEffects.playError();
      setError('No se pudo guardar el número en este momento. Intenta nuevamente.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto">
      <div className="bg-[#0b101b] border border-amber-500/50 rounded-3xl p-6 sm:p-7 max-w-md w-full shadow-2xl relative glow-amber my-auto">
        {/* Header */}
        <div className="text-center mb-5">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center mx-auto mb-3 text-amber-400 shadow-lg shadow-amber-500/15">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h3 className="text-lg font-black text-white">
            Actualiza tu Número de Teléfono
          </h3>
          <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
            Hola <strong className="text-emerald-400">{account.displayName || account.username}</strong>, para continuar usando tu billetera en <strong>Sala de Juegos Damihan</strong> necesitamos validar tu número de WhatsApp en el nuevo formato oficial.
          </p>
        </div>

        {currentPhoneText && (
          <div className="mb-4 bg-slate-900/90 border border-slate-800 rounded-xl px-3.5 py-2.5 text-[11px] text-slate-400 flex items-center justify-between gap-2">
            <span>Número registrado actualmente:</span>
            <span className="font-mono font-bold text-rose-300 truncate">{currentPhoneText}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-slate-200 block mb-1.5">
              Número de Teléfono / WhatsApp
            </label>
            <div className="flex items-stretch bg-slate-950 border border-slate-800 rounded-xl overflow-hidden focus-within:border-emerald-400 transition-colors">
              <span className="px-3 py-2.5 bg-slate-900 border-r border-slate-800 text-xs font-mono font-black text-emerald-400 flex items-center select-none shrink-0">
                +58
              </span>
              <input
                type="tel"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={10}
                required
                autoFocus
                placeholder="4241234567"
                value={phoneDigits}
                onChange={handleDigitsChange}
                className="w-full bg-transparent px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none font-mono tracking-wider"
              />
              <div className="pr-3 flex items-center gap-1.5 shrink-0">
                <span className="text-[10px] font-mono text-slate-500">
                  {phoneDigits.length}/10
                </span>
                <Phone className="w-3.5 h-3.5 text-slate-500" />
              </div>
            </div>
            <p className="text-[11px] text-slate-400 mt-1.5 leading-snug">
              Escribe solo los 10 dígitos de tu número sin colocar el 0 inicial (ej. <span className="font-mono text-emerald-400">4241234567</span>)
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-950/50 border border-rose-800/60 text-rose-300 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-950/50 border border-emerald-800/60 text-emerald-300 text-xs">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              <span>{successMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 px-4 rounded-xl font-black text-xs uppercase tracking-wide bg-gradient-to-r from-emerald-500 via-teal-400 to-cyan-500 text-slate-950 shadow-lg shadow-emerald-500/25 hover:brightness-110 active:scale-[0.98] transition-all cursor-pointer glow-emerald disabled:opacity-50"
          >
            {loading ? 'Guardando número...' : 'Guardar Número y Continuar'}
          </button>
        </form>

        <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500">
          <span>Formato guardado: +58 + 10 dígitos</span>
          <button
            type="button"
            onClick={onLogout}
            disabled={loading}
            className="inline-flex items-center gap-1 text-slate-400 hover:text-rose-300 font-semibold transition-colors cursor-pointer"
          >
            <LogOut className="w-3 h-3" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </div>
    </div>
  );
};
