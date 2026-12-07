import React, { useState, useEffect } from 'react';
import {
  X,
  ClipboardList,
  Sparkles,
  CheckCircle2,
  Clock,
  AlertCircle,
  Loader2,
  Gift,
  LogIn,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { MonthlyPassSurveyResponse } from '../types';
import { soundEffects } from '../utils/audio';

interface MonthlyPassSurveyModalProps {
  isOpen: boolean;
  onClose: () => void;
  isLoggedIn: boolean;
  existingResponse?: MonthlyPassSurveyResponse | null;
  onOpenAuthModal?: () => void;
  onSubmitSurvey: (answers: {
    preferredPass: MonthlyPassSurveyResponse['preferredPass'];
    deliveryPreference: MonthlyPassSurveyResponse['deliveryPreference'];
    visitFrequency: MonthlyPassSurveyResponse['visitFrequency'];
  }) => Promise<{ ok: boolean; message: string; response?: MonthlyPassSurveyResponse }>;
}

export const PASS_OPTIONS: Array<{
  value: MonthlyPassSurveyResponse['preferredPass'];
  label: string;
  hint: string;
}> = [
  {
    value: 'pass_3_4h',
    label: 'Pase de $3 (4 horas)',
    hint: '$0.75/hora · Ahorras $1 frente a la tarifa normal',
  },
  {
    value: 'pass_5_7h',
    label: 'Pase de $5 (7 horas)',
    hint: '$0.71/hora · Ahorras $2 frente a la tarifa normal',
  },
  {
    value: 'none_hourly',
    label: 'Ninguno, prefiero pagar por hora normal',
    hint: 'Tarifa estándar de $1/hora por visita',
  },
];

export const DELIVERY_OPTIONS: Array<{
  value: MonthlyPassSurveyResponse['deliveryPreference'];
  label: string;
}> = [
  {
    value: 'daily_accumulable',
    label: 'Recompensa diaria (minutos acumulables)',
  },
  {
    value: 'weekly_fixed',
    label: 'Recompensa semanal (bloque fijo cada semana)',
  },
];

export const FREQUENCY_OPTIONS: Array<{
  value: MonthlyPassSurveyResponse['visitFrequency'];
  label: string;
}> = [
  {
    value: 'multiple_weekly',
    label: 'Varias veces por semana',
  },
  {
    value: 'weekly_weekends',
    label: 'Una vez por semana / fines de semana',
  },
  {
    value: 'occasional',
    label: 'De vez en cuando',
  },
];

export const MonthlyPassSurveyModal: React.FC<MonthlyPassSurveyModalProps> = ({
  isOpen,
  onClose,
  isLoggedIn,
  existingResponse,
  onOpenAuthModal,
  onSubmitSurvey,
}) => {
  const [preferredPass, setPreferredPass] =
    useState<MonthlyPassSurveyResponse['preferredPass'] | null>(null);
  const [deliveryPreference, setDeliveryPreference] =
    useState<MonthlyPassSurveyResponse['deliveryPreference'] | null>(null);
  const [visitFrequency, setVisitFrequency] =
    useState<MonthlyPassSurveyResponse['visitFrequency'] | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedRecord, setSubmittedRecord] = useState<MonthlyPassSurveyResponse | null>(null);

  useEffect(() => {
    if (isOpen) {
      setErrorMsg(null);
      if (existingResponse) {
        setSubmittedRecord(existingResponse);
        setPreferredPass(existingResponse.preferredPass);
        setDeliveryPreference(existingResponse.deliveryPreference);
        setVisitFrequency(existingResponse.visitFrequency);
      } else {
        setSubmittedRecord(null);
      }
    }
  }, [isOpen, existingResponse]);

  if (!isOpen) return null;

  const activeCompleted = submittedRecord || existingResponse || null;
  const allAnswered = !!(preferredPass && deliveryPreference && visitFrequency);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isLoggedIn) {
      setErrorMsg('Debes iniciar sesión en tu cuenta para enviar la encuesta y recibir los 15 minutos.');
      return;
    }

    if (!preferredPass || !deliveryPreference || !visitFrequency) {
      soundEffects.playError();
      setErrorMsg('Por favor responde las 3 preguntas antes de enviar tu respuesta.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await onSubmitSurvey({
        preferredPass,
        deliveryPreference,
        visitFrequency,
      });

      if (!result.ok) {
        soundEffects.playError();
        setErrorMsg(result.message);
        return;
      }

      soundEffects.playWin();
      try {
        confetti({
          particleCount: 95,
          spread: 75,
          origin: { y: 0.55 },
          colors: ['#10b981', '#06b6d4', '#f59e0b'],
        });
      } catch {
        // Ignore confetti errors
      }

      if (result.response) {
        setSubmittedRecord(result.response);
      }
    } catch (err) {
      console.error('Survey submission error:', err);
      soundEffects.playError();
      setErrorMsg('Ocurrió un error al registrar tu respuesta. Inténtalo nuevamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-3xl bg-[#0b101b] border border-slate-800 shadow-2xl">
        {/* Modal Header */}
        <div className="sticky top-0 z-10 bg-[#0b101b]/95 backdrop-blur-md px-5 py-4 border-b border-slate-800/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500/20 to-cyan-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-white truncate">
                  Encuesta: Pases Mensuales
                </h2>
                <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300">
                  <Gift className="w-3 h-3" />
                  +15 MIN
                </span>
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                Tu opinión nos ayuda a crear mejores beneficios en sala
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              soundEffects.playTick(0.95);
              onClose();
            }}
            aria-label="Cerrar encuesta"
            className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Intro Explanation Box */}
          <div className="rounded-2xl p-4 bg-gradient-to-br from-[#0e1928] to-[#0a131f] border border-cyan-500/35 space-y-3">
            <div className="flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                Estamos evaluando implementar dos modelos de{' '}
                <strong className="text-white">Pase Mensual (30 días)</strong> con horas
                garantizadas a un menor costo que la tarifa normal (
                <strong className="text-cyan-300">$1/hora</strong>):
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl p-3 bg-slate-950/80 border border-emerald-500/30">
                <span className="font-mono text-[10px] uppercase tracking-wider text-emerald-400 font-bold block">
                  Opción A
                </span>
                <span className="font-extrabold text-white text-sm block mt-0.5">
                  Pase de $3 por 4 horas
                </span>
                <span className="text-[11px] text-slate-400">
                  4 horas garantizadas durante 30 días
                </span>
              </div>
              <div className="rounded-xl p-3 bg-slate-950/80 border border-cyan-500/30">
                <span className="font-mono text-[10px] uppercase tracking-wider text-cyan-400 font-bold block">
                  Opción B
                </span>
                <span className="font-extrabold text-white text-sm block mt-0.5">
                  Pase de $5 por 7 horas
                </span>
                <span className="text-[11px] text-slate-400">
                  7 horas garantizadas durante 30 días
                </span>
              </div>
            </div>
          </div>

          {/* Confirmation Screen if Already Submitted */}
          {activeCompleted ? (
            <div className="rounded-2xl p-5 bg-emerald-950/35 border border-emerald-500/50 text-center space-y-3 animate-in fade-in duration-200">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base sm:text-lg font-black text-white">
                  ¡Tu respuesta fue registrada!
                </h3>
                <p className="text-xs sm:text-sm text-emerald-200">
                  Se acreditaron automáticamente{' '}
                  <strong className="text-emerald-300 font-mono">+15 minutos</strong> a tu cuenta.
                </p>
              </div>

              <div className="text-left rounded-xl p-3.5 bg-slate-950/80 border border-slate-800 space-y-2 text-xs">
                <div>
                  <span className="text-slate-400 block text-[11px]">
                    1. Pase elegido:
                  </span>
                  <span className="font-bold text-white">
                    {PASS_OPTIONS.find((o) => o.value === activeCompleted.preferredPass)?.label}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">
                    2. Entrega preferida:
                  </span>
                  <span className="font-bold text-white">
                    {
                      DELIVERY_OPTIONS.find((o) => o.value === activeCompleted.deliveryPreference)
                        ?.label
                    }
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">
                    3. Frecuencia de visita:
                  </span>
                  <span className="font-bold text-white">
                    {FREQUENCY_OPTIONS.find((o) => o.value === activeCompleted.visitFrequency)?.label}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 text-slate-950 font-black text-xs sm:text-sm hover:brightness-110 transition-all cursor-pointer"
              >
                Volver a mi billetera
              </button>
            </div>
          ) : !isLoggedIn ? (
            <div className="rounded-2xl p-5 bg-slate-900/90 border border-amber-500/40 text-center space-y-3">
              <AlertCircle className="w-8 h-8 text-amber-400 mx-auto" />
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-white">
                  Inicia sesión para participar
                </h3>
                <p className="text-xs text-slate-300">
                  La encuesta es única por cuenta para poder acreditar tus{' '}
                  <strong className="text-emerald-400">+15 minutos</strong> directamente a tu saldo.
                </p>
              </div>
              {onOpenAuthModal && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAuthModal();
                  }}
                  className="py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 text-slate-950 font-black text-xs inline-flex items-center gap-2 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>Iniciar Sesión / Registrarse</span>
                </button>
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Question 1 */}
              <div className="space-y-2.5">
                <label className="block text-xs sm:text-sm font-bold text-white">
                  1. ¿Cuál de los dos pases elegirías si decidieras suscribirte?
                </label>
                <div className="space-y-2">
                  {PASS_OPTIONS.map((opt) => {
                    const selected = preferredPass === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          soundEffects.playTick(1.05);
                          setPreferredPass(opt.value);
                          setErrorMsg(null);
                        }}
                        className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                          selected
                            ? 'bg-emerald-950/50 border-emerald-400 shadow-md shadow-emerald-500/10'
                            : 'bg-slate-900/70 hover:bg-slate-900 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <div>
                          <span
                            className={`text-xs sm:text-sm font-bold block ${
                              selected ? 'text-emerald-300' : 'text-slate-100'
                            }`}
                          >
                            {opt.label}
                          </span>
                          <span className="text-[11px] text-slate-400 block mt-0.5">
                            {opt.hint}
                          </span>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                            selected
                              ? 'border-emerald-400 bg-emerald-400 text-slate-950'
                              : 'border-slate-600'
                          }`}
                        >
                          {selected && <span className="w-2 h-2 rounded-full bg-slate-950" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Question 2 */}
              <div className="space-y-2.5">
                <label className="block text-xs sm:text-sm font-bold text-white">
                  2. ¿Cómo prefieres que se entreguen los minutos del pase?
                </label>
                <div className="space-y-2">
                  {DELIVERY_OPTIONS.map((opt) => {
                    const selected = deliveryPreference === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          soundEffects.playTick(1.05);
                          setDeliveryPreference(opt.value);
                          setErrorMsg(null);
                        }}
                        className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                          selected
                            ? 'bg-cyan-950/50 border-cyan-400 shadow-md shadow-cyan-500/10'
                            : 'bg-slate-900/70 hover:bg-slate-900 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <span
                          className={`text-xs sm:text-sm font-bold ${
                            selected ? 'text-cyan-300' : 'text-slate-100'
                          }`}
                        >
                          {opt.label}
                        </span>
                        <span
                          className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                            selected
                              ? 'border-cyan-400 bg-cyan-400 text-slate-950'
                              : 'border-slate-600'
                          }`}
                        >
                          {selected && <span className="w-2 h-2 rounded-full bg-slate-950" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Question 3 */}
              <div className="space-y-2.5">
                <label className="block text-xs sm:text-sm font-bold text-white">
                  3. ¿Con qué frecuencia vienes a la sala?
                </label>
                <div className="space-y-2">
                  {FREQUENCY_OPTIONS.map((opt) => {
                    const selected = visitFrequency === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          soundEffects.playTick(1.05);
                          setVisitFrequency(opt.value);
                          setErrorMsg(null);
                        }}
                        className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                          selected
                            ? 'bg-amber-950/40 border-amber-400 shadow-md shadow-amber-500/10'
                            : 'bg-slate-900/70 hover:bg-slate-900 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <span
                          className={`text-xs sm:text-sm font-bold ${
                            selected ? 'text-amber-300' : 'text-slate-100'
                          }`}
                        >
                          {opt.label}
                        </span>
                        <span
                          className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                            selected
                              ? 'border-amber-400 bg-amber-400 text-slate-950'
                              : 'border-slate-600'
                          }`}
                        >
                          {selected && <span className="w-2 h-2 rounded-full bg-slate-950" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {errorMsg && (
                <div className="rounded-xl p-3 bg-rose-950/50 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className={`w-full py-3.5 px-5 rounded-xl font-black text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  allAnswered
                    ? 'bg-gradient-to-r from-emerald-500 via-teal-400 to-cyan-500 text-slate-950 shadow-lg shadow-emerald-500/20 hover:brightness-110 active:scale-[0.99]'
                    : 'bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700'
                } disabled:opacity-60`}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Registrando respuesta...</span>
                  </>
                ) : (
                  <>
                    <Clock className="w-4 h-4" />
                    <span>Enviar Encuesta y Recibir +15 Minutos</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
