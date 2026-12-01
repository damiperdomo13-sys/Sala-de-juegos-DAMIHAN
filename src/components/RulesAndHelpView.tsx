import React from 'react';
import {
  ArrowLeft,
  ShieldAlert,
  HelpCircle,
  UserCheck,
  Users,
  KeyRound,
  BookOpen,
} from 'lucide-react';
import { soundEffects } from '../utils/audio';

interface RulesAndHelpViewProps {
  onBack: () => void;
}

interface RuleItem {
  id: string;
  title: string;
  description: string;
  icon: React.ReactNode;
}

const USAGE_RULES: RuleItem[] = [
  {
    id: 'rule-own-time',
    title: 'Solo juega quien canjea su tiempo',
    description:
      'Cada quien juega con su propio tiempo. Si vienes a canjear minutos, es para que tú juegues aquí; no puedes canjear minutos de otra cuenta para pasárselos a alguien más ni usar minutos de otra persona si esa persona no está jugando aquí.',
    icon: <UserCheck className="w-4 h-4 text-amber-400" />,
  },
  {
    id: 'rule-real-invites',
    title: 'Invita a quienes sí van a jugar',
    description:
      'Invita solo a personas que realmente vengan y estén interesadas en jugar en la sala. El invitado debe venir a escanear el QR para recibir sus 20 minutos, así que invita a quien sí vaya a jugar aquí.',
    icon: <Users className="w-4 h-4 text-amber-400" />,
  },
];

const HELP_ITEMS: RuleItem[] = [
  {
    id: 'help-account-recovery',
    title: 'Recuperación de datos de acceso',
    description:
      'Si llegas a olvidar tu nombre de usuario o contraseña y pierdes el acceso a tu cuenta, habla directamente con el dueño/encargado de la sala para que te ayude a recuperar o restablecer tus datos.',
    icon: <KeyRound className="w-4 h-4 text-cyan-400" />,
  },
];

export const RulesAndHelpView: React.FC<RulesAndHelpViewProps> = ({ onBack }) => {
  const handleBack = () => {
    soundEffects.playTick(1.0);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    onBack();
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 animate-in fade-in duration-200">
      {/* Top Navigation & Clean Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0b101b] p-4 sm:p-5 rounded-2xl border border-slate-800/90 shadow-md">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-700/80 flex items-center justify-center text-emerald-400 shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-black text-white tracking-tight">
              Normas y Ayuda
            </h1>
            <p className="text-xs text-slate-400">
              Reglas de uso y aclaraciones de Sala de Juegos Damihan
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleBack}
          className="py-2 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 hover:text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-4 h-4 text-emerald-400" />
          <span>Volver al inicio</span>
        </button>
      </div>

      {/* Categoría 1: Normas de Uso (Estilo visual de regla / aviso) */}
      <section className="rounded-2xl p-5 sm:p-6 bg-gradient-to-br from-[#16110a] via-[#0d1018] to-[#0b101b] border border-amber-500/35 shadow-lg space-y-4">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-amber-500/20">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-amber-200 tracking-wide">
                Normas de Uso
              </h2>
              <p className="text-[11px] text-amber-300/75">
                Condiciones importantes para canjes e invitaciones en la sala
              </p>
            </div>
          </div>
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-amber-950/80 border border-amber-700/60 text-amber-300">
            Reglas
          </span>
        </div>

        <div className="space-y-3">
          {USAGE_RULES.map((rule, index) => (
            <article
              key={rule.id}
              className="rounded-xl p-4 bg-slate-950/75 border border-amber-500/25 border-l-4 border-l-amber-400 flex items-start gap-3.5"
            >
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center shrink-0 mt-0.5">
                {rule.icon}
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-mono font-bold text-amber-400 uppercase">
                    Norma 0{index + 1}
                  </span>
                  <h3 className="text-sm font-extrabold text-white">
                    {rule.title}
                  </h3>
                </div>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {rule.description}
                </p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Categoría 2: Ayuda y Cuenta (Estilo visual de soporte / aclaración) */}
      <section className="rounded-2xl p-5 sm:p-6 bg-gradient-to-br from-[#091520] via-[#0b111c] to-[#0b101b] border border-cyan-500/35 shadow-lg space-y-4">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-cyan-500/20">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center text-cyan-400 shrink-0">
              <HelpCircle className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-cyan-200 tracking-wide">
                Ayuda y Cuenta
              </h2>
              <p className="text-[11px] text-cyan-300/75">
                Soporte y aclaraciones sobre tu acceso personal
              </p>
            </div>
          </div>
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-cyan-950/80 border border-cyan-700/60 text-cyan-300">
            Soporte
          </span>
        </div>

        <div className="space-y-3">
          {HELP_ITEMS.map((item) => (
            <article
              key={item.id}
              className="rounded-xl p-4 bg-slate-950/75 border border-cyan-500/25 border-l-4 border-l-cyan-400 flex items-start gap-3.5"
            >
              <div className="w-8 h-8 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center shrink-0 mt-0.5">
                {item.icon}
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-extrabold text-white">
                  {item.title}
                </h3>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {item.description}
                </p>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
};
