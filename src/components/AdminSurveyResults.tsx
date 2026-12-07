import React, { useState } from 'react';
import {
  BarChart3,
  ArrowLeft,
  Users,
  ChevronDown,
  ChevronUp,
  Trash2,
  RotateCcw,
  Calendar,
  AlertCircle,
  CheckCircle2,
  ClipboardList,
} from 'lucide-react';
import { MonthlyPassSurveyResponse } from '../types';
import {
  PASS_OPTIONS,
  DELIVERY_OPTIONS,
  FREQUENCY_OPTIONS,
} from './MonthlyPassSurveyModal';
import { soundEffects } from '../utils/audio';

interface AdminSurveyResultsProps {
  responses: MonthlyPassSurveyResponse[];
  onDeleteResponse: (username: string) => Promise<boolean> | boolean;
  onBackToScanner?: () => void;
}

export const AdminSurveyResults: React.FC<AdminSurveyResultsProps> = ({
  responses,
  onDeleteResponse,
  onBackToScanner,
}) => {
  const [isDetailOpen, setIsDetailOpen] = useState<boolean>(false);
  const [confirmDeleteUsername, setConfirmDeleteUsername] = useState<string | null>(null);
  const [deletingUsername, setDeletingUsername] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const totalCount = responses.length;

  const getWinnerValue = <T extends string>(
    values: T[],
    countsMap: Record<string, number>
  ): T | null => {
    if (totalCount === 0) return null;
    let maxVal = -1;
    let winner: T | null = null;
    values.forEach((v) => {
      const c = countsMap[v] || 0;
      if (c > maxVal) {
        maxVal = c;
        winner = v;
      }
    });
    return maxVal > 0 ? winner : null;
  };

  const passCounts: Record<string, number> = {};
  const deliveryCounts: Record<string, number> = {};
  const frequencyCounts: Record<string, number> = {};

  responses.forEach((r) => {
    passCounts[r.preferredPass] = (passCounts[r.preferredPass] || 0) + 1;
    deliveryCounts[r.deliveryPreference] = (deliveryCounts[r.deliveryPreference] || 0) + 1;
    frequencyCounts[r.visitFrequency] = (frequencyCounts[r.visitFrequency] || 0) + 1;
  });

  const winningPass = getWinnerValue(
    PASS_OPTIONS.map((o) => o.value),
    passCounts
  );
  const winningDelivery = getWinnerValue(
    DELIVERY_OPTIONS.map((o) => o.value),
    deliveryCounts
  );
  const winningFrequency = getWinnerValue(
    FREQUENCY_OPTIONS.map((o) => o.value),
    frequencyCounts
  );

  const formatDateTime = (ts?: number) => {
    if (!ts) return 'Sin fecha';
    return new Date(ts).toLocaleString('es-ES', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const handleConfirmDelete = async (resp: MonthlyPassSurveyResponse) => {
    if (deletingUsername) return;
    setDeletingUsername(resp.username);
    setActionMessage(null);
    try {
      const ok = await onDeleteResponse(resp.username);
      if (ok) {
        soundEffects.playTick(1.0);
        setActionMessage({
          type: 'success',
          text: `Se eliminó y reinició la respuesta de ${resp.displayName} (@${resp.username}).`,
        });
      } else {
        soundEffects.playError();
        setActionMessage({
          type: 'error',
          text: `No se pudo eliminar la respuesta de @${resp.username} en Firebase.`,
        });
      }
    } catch {
      soundEffects.playError();
      setActionMessage({
        type: 'error',
        text: `Error al reiniciar la respuesta de @${resp.username}.`,
      });
    } finally {
      setDeletingUsername(null);
      setConfirmDeleteUsername(null);
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Header & Global Total KPI */}
      <div className="bg-[#0b101b] rounded-2xl p-5 border border-slate-800 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-cyan-500/20 to-emerald-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-300 shrink-0">
            <BarChart3 className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-extrabold text-white text-base md:text-lg">
                Resultados de Encuesta · Pases Mensuales
              </h3>
              <span className="text-[10px] font-mono font-bold bg-emerald-950/80 text-emerald-300 border border-emerald-700/70 px-2 py-0.5 rounded-full">
                TIEMPO REAL
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Resumen estadístico global de votos recibidos y detalle por cliente.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="px-4 py-2 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center gap-2.5">
            <Users className="w-4 h-4 text-cyan-400" />
            <div>
              <span className="text-[10px] text-slate-400 uppercase font-mono block leading-none">
                Total respuestas
              </span>
              <span className="text-lg font-black text-white font-mono leading-tight">
                {totalCount}
              </span>
            </div>
          </div>

          {onBackToScanner && (
            <button
              type="button"
              onClick={() => {
                soundEffects.playTick(1.0);
                onBackToScanner();
              }}
              className="py-2.5 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-cyan-300 font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Volver a Caja</span>
            </button>
          )}
        </div>
      </div>

      {/* Action Feedback Banner */}
      {actionMessage && (
        <div
          className={`rounded-2xl p-3.5 border text-xs flex items-center justify-between gap-3 ${
            actionMessage.type === 'success'
              ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-950/40 border-rose-500/40 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {actionMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{actionMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionMessage(null)}
            className="text-slate-400 hover:text-white text-[11px] font-bold cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Global Statistical Summary (3 Questions) */}
      {totalCount === 0 ? (
        <div className="bg-[#0b101b] rounded-2xl p-10 border border-slate-800 text-center space-y-2">
          <ClipboardList className="w-10 h-10 text-slate-600 mx-auto" />
          <h4 className="text-sm font-bold text-white">
            Aún no hay respuestas registradas
          </h4>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            En cuanto los clientes respondan la encuesta de Pases Mensuales, verás aquí los conteos, porcentajes y barras en tiempo real.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Question 1 Card */}
          <div className="bg-[#0b101b] rounded-2xl p-5 border border-slate-800 shadow-md space-y-4">
            <div>
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-400">
                Pregunta 1 · Preferencia de Pase
              </span>
              <h4 className="text-sm font-extrabold text-white mt-1">
                ¿Cuál de los dos pases elegirías si decidieras suscribirte?
              </h4>
            </div>

            <div className="space-y-3">
              {PASS_OPTIONS.map((opt) => {
                const count = passCounts[opt.value] || 0;
                const pct = totalCount > 0 ? Math.round((count / totalCount) * 100) : 0;
                const isWinner = winningPass === opt.value;
                return (
                  <div
                    key={opt.value}
                    className={`p-3 rounded-xl border ${
                      isWinner
                        ? 'bg-emerald-950/25 border-emerald-500/40'
                        : 'bg-slate-950/60 border-slate-800/80'
                    } space-y-2`}
                  >
                    <div className="flex items-start justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-200 leading-snug">
                        {opt.label}
                        {isWinner && (
                          <span className="ml-1.5 inline-block text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                            Predomina
                          </span>
                        )}
                      </span>
                      <span className="font-mono font-black text-white shrink-0">
                        {count} {count === 1 ? 'voto' : 'votos'} · {pct}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Question 2 Card */}
          <div className="bg-[#0b101b] rounded-2xl p-5 border border-slate-800 shadow-md space-y-4">
            <div>
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-400">
                Pregunta 2 · Entrega de Minutos
              </span>
              <h4 className="text-sm font-extrabold text-white mt-1">
                ¿Cómo prefieres que se entreguen los minutos del pase?
              </h4>
            </div>

            <div className="space-y-3">
              {DELIVERY_OPTIONS.map((opt) => {
                const count = deliveryCounts[opt.value] || 0;
                const pct = totalCount > 0 ? Math.round((count / totalCount) * 100) : 0;
                const isWinner = winningDelivery === opt.value;
                return (
                  <div
                    key={opt.value}
                    className={`p-3 rounded-xl border ${
                      isWinner
                        ? 'bg-cyan-950/25 border-cyan-500/40'
                        : 'bg-slate-950/60 border-slate-800/80'
                    } space-y-2`}
                  >
                    <div className="flex items-start justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-200 leading-snug">
                        {opt.label}
                        {isWinner && (
                          <span className="ml-1.5 inline-block text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                            Predomina
                          </span>
                        )}
                      </span>
                      <span className="font-mono font-black text-white shrink-0">
                        {count} {count === 1 ? 'voto' : 'votos'} · {pct}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-cyan-400 to-blue-500 rounded-full transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Question 3 Card */}
          <div className="bg-[#0b101b] rounded-2xl p-5 border border-slate-800 shadow-md space-y-4">
            <div>
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-400">
                Pregunta 3 · Frecuencia de Clientes
              </span>
              <h4 className="text-sm font-extrabold text-white mt-1">
                ¿Con qué frecuencia vienes a la sala?
              </h4>
            </div>

            <div className="space-y-3">
              {FREQUENCY_OPTIONS.map((opt) => {
                const count = frequencyCounts[opt.value] || 0;
                const pct = totalCount > 0 ? Math.round((count / totalCount) * 100) : 0;
                const isWinner = winningFrequency === opt.value;
                return (
                  <div
                    key={opt.value}
                    className={`p-3 rounded-xl border ${
                      isWinner
                        ? 'bg-amber-950/25 border-amber-500/40'
                        : 'bg-slate-950/60 border-slate-800/80'
                    } space-y-2`}
                  >
                    <div className="flex items-start justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-200 leading-snug">
                        {opt.label}
                        {isWinner && (
                          <span className="ml-1.5 inline-block text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                            Predomina
                          </span>
                        )}
                      </span>
                      <span className="font-mono font-black text-white shrink-0">
                        {count} {count === 1 ? 'voto' : 'votos'} · {pct}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-amber-400 to-orange-500 rounded-full transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Collapsible Individual Responses Table / List */}
      <div className="bg-[#0b101b] rounded-2xl border border-slate-800 shadow-lg overflow-hidden">
        <button
          type="button"
          onClick={() => {
            soundEffects.playTick(1.0);
            setIsDetailOpen((prev) => !prev);
          }}
          className="w-full p-4 sm:p-5 flex items-center justify-between gap-3 text-left hover:bg-slate-900/60 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-slate-900 border border-slate-700 flex items-center justify-center text-slate-300 shrink-0">
              <ClipboardList className="w-4 h-4 text-cyan-400" />
            </div>
            <div>
              <h4 className="font-extrabold text-white text-sm sm:text-base flex items-center gap-2">
                <span>Detalle Individual de Respuestas</span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-cyan-300 border border-slate-700">
                  {totalCount}
                </span>
              </h4>
              <p className="text-xs text-slate-400">
                Despliega para ver cada cliente, fecha/hora, sus 3 opciones elegidas o reiniciar respuestas de prueba.
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-300 bg-slate-900 border border-slate-700 px-3 py-1.5 rounded-xl shrink-0">
            <span>{isDetailOpen ? 'Ocultar' : 'Desplegar'}</span>
            {isDetailOpen ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </span>
        </button>

        {isDetailOpen && (
          <div className="border-t border-slate-800/80 p-4 sm:p-5 space-y-3 animate-in fade-in duration-200">
            {totalCount === 0 ? (
              <p className="text-xs text-slate-400 text-center py-4">
                No hay respuestas individuales para mostrar.
              </p>
            ) : (
              <>
                {/* Desktop Table View */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-[11px] uppercase font-mono text-slate-400">
                        <th className="py-2.5 px-3">Cliente</th>
                        <th className="py-2.5 px-3">Fecha / Hora</th>
                        <th className="py-2.5 px-3">1. Pase</th>
                        <th className="py-2.5 px-3">2. Entrega</th>
                        <th className="py-2.5 px-3">3. Frecuencia</th>
                        <th className="py-2.5 px-3 text-right">Acción</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {responses.map((resp) => {
                        const passLabel =
                          PASS_OPTIONS.find((o) => o.value === resp.preferredPass)?.label ||
                          resp.preferredPass;
                        const deliveryLabel =
                          DELIVERY_OPTIONS.find((o) => o.value === resp.deliveryPreference)
                            ?.label || resp.deliveryPreference;
                        const freqLabel =
                          FREQUENCY_OPTIONS.find((o) => o.value === resp.visitFrequency)?.label ||
                          resp.visitFrequency;
                        const isConfirming = confirmDeleteUsername === resp.username;
                        const isDeleting = deletingUsername === resp.username;

                        return (
                          <tr key={resp.username} className="hover:bg-slate-900/40">
                            <td className="py-3 px-3 align-top">
                              <span className="font-bold text-white block">
                                {resp.displayName || resp.username}
                              </span>
                              <span className="font-mono text-[11px] text-cyan-400">
                                @{resp.username}
                              </span>
                            </td>
                            <td className="py-3 px-3 align-top text-slate-400 whitespace-nowrap">
                              {formatDateTime(resp.submittedAt)}
                            </td>
                            <td className="py-3 px-3 align-top text-emerald-300 font-semibold">
                              {passLabel}
                            </td>
                            <td className="py-3 px-3 align-top text-cyan-200">{deliveryLabel}</td>
                            <td className="py-3 px-3 align-top text-amber-200">{freqLabel}</td>
                            <td className="py-3 px-3 align-top text-right whitespace-nowrap">
                              {isConfirming ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => handleConfirmDelete(resp)}
                                    className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 font-black text-[11px] cursor-pointer disabled:opacity-50"
                                  >
                                    {isDeleting ? 'Borrando...' : 'Confirmar'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => setConfirmDeleteUsername(null)}
                                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold cursor-pointer"
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    soundEffects.playTick(0.95);
                                    setConfirmDeleteUsername(resp.username);
                                  }}
                                  title="Eliminar o reiniciar esta respuesta de prueba"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-950/40 hover:bg-rose-500/20 border border-rose-500/35 text-rose-300 text-[11px] font-bold transition-colors cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Reiniciar</span>
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards View */}
                <div className="md:hidden space-y-3">
                  {responses.map((resp) => {
                    const passLabel =
                      PASS_OPTIONS.find((o) => o.value === resp.preferredPass)?.label ||
                      resp.preferredPass;
                    const deliveryLabel =
                      DELIVERY_OPTIONS.find((o) => o.value === resp.deliveryPreference)?.label ||
                      resp.deliveryPreference;
                    const freqLabel =
                      FREQUENCY_OPTIONS.find((o) => o.value === resp.visitFrequency)?.label ||
                      resp.visitFrequency;
                    const isConfirming = confirmDeleteUsername === resp.username;
                    const isDeleting = deletingUsername === resp.username;

                    return (
                      <div
                        key={resp.username}
                        className="rounded-xl p-3.5 bg-slate-950/75 border border-slate-800 space-y-2.5 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="font-bold text-white block">
                              {resp.displayName || resp.username}
                            </span>
                            <span className="font-mono text-[11px] text-cyan-400">
                              @{resp.username}
                            </span>
                          </div>
                          <span className="text-[10px] text-slate-400 flex items-center gap-1 shrink-0">
                            <Calendar className="w-3 h-3" />
                            {formatDateTime(resp.submittedAt)}
                          </span>
                        </div>

                        <div className="space-y-1 text-[11px] pt-1 border-t border-slate-800/80">
                          <p>
                            <span className="text-slate-400">1. Pase:</span>{' '}
                            <strong className="text-emerald-300">{passLabel}</strong>
                          </p>
                          <p>
                            <span className="text-slate-400">2. Entrega:</span>{' '}
                            <strong className="text-cyan-200">{deliveryLabel}</strong>
                          </p>
                          <p>
                            <span className="text-slate-400">3. Frecuencia:</span>{' '}
                            <strong className="text-amber-200">{freqLabel}</strong>
                          </p>
                        </div>

                        <div className="pt-1 flex justify-end">
                          {isConfirming ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => handleConfirmDelete(resp)}
                                className="px-3 py-1.5 rounded-lg bg-rose-500 text-slate-950 font-black text-[11px] cursor-pointer disabled:opacity-50"
                              >
                                {isDeleting ? 'Borrando...' : 'Confirmar borrado'}
                              </button>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => setConfirmDeleteUsername(null)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-[11px] font-semibold cursor-pointer"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                soundEffects.playTick(0.95);
                                setConfirmDeleteUsername(resp.username);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-950/40 border border-rose-500/35 text-rose-300 text-[11px] font-bold cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Eliminar / Reiniciar</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
