'use client';

import { useState, useEffect, useRef } from 'react';
import { KPI, Saisie } from '../types/kpi';
import KPIDetails from './KPIDetails';
import Confetti from './Confetti';
import { getKPIStatus } from '../utils/kpiColors';

interface KPICardProps {
  kpi: KPI;
  saisie: Saisie;
  objectif: number | null;
  details: any[];
  onChange: (saisie: Saisie) => void;
  onDetailsChange: (details: any[]) => void;
}

export default function KPICard({ kpi, saisie, objectif, details, onChange, onDetailsChange }: KPICardProps) {
  const [showConfetti, setShowConfetti] = useState(false);
  const status = getKPIStatus(saisie.valeur, objectif);

  // Confettis uniquement quand l'utilisateur vient d'atteindre l'objectif
  const aSaisi = useRef(false);
  useEffect(() => {
    if (aSaisi.current && status.showConfetti && saisie.valeur !== null) {
      setShowConfetti(true);
      const timer = setTimeout(() => setShowConfetti(false), 2000);
      return () => clearTimeout(timer);
    }
  }, [status.showConfetti, saisie.valeur]);

  const handleValueChange = (value: string) => {
    const numValue = value === '' ? null : parseInt(value, 10);
    if (numValue !== null && (numValue < 0 || isNaN(numValue))) return;

    aSaisi.current = true;
    onChange({
      ...saisie,
      valeur: numValue,
    });
  };

  const handleCommentChange = (comment: string) => {
    onChange({
      ...saisie,
      commentaire: comment,
    });
  };

  return (
    <div className={`bg-white rounded-lg p-4 border border-gray-200 border-l-4 ${status.borderColor}`}>
      {/* Confettis */}
      {showConfetti && <Confetti show={showConfetti} />}

      {/* En-tête */}
      <div className="flex items-start justify-between mb-3">
        <div className="flex-1">
          <h3 className={`font-semibold text-lg flex items-center gap-2 ${status.color}`}>
            {kpi.libelle}
            {kpi.infobulle && (
              <span className="text-gray-400 text-sm" title={kpi.infobulle}>
                ℹ️
              </span>
            )}
          </h3>
          {objectif !== null && kpi.hasObjectif && (
            <p className="text-sm text-gray-600">
              Objectif : {kpi.code === 'conversion' ? `${objectif}%` : objectif}
            </p>
          )}
        </div>
      </div>

      {/* Champ de saisie */}
      <div className="mb-3">
        {kpi.calcule ? (
          <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 text-center">
            <span className="text-2xl font-bold text-black">
              {saisie.valeur !== null ? `${saisie.valeur}%` : '—'}
            </span>
            <p className="text-xs text-black mt-1">Calculé automatiquement</p>
          </div>
        ) : (
          <input
            type="number"
            min="0"
            step="1"
            value={saisie.valeur ?? ''}
            onChange={(e) => handleValueChange(e.target.value)}
            placeholder="Saisir la valeur"
            className={`w-full px-4 py-3 text-lg border-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-gvert focus:border-transparent border-gray-200`}
          />
        )}
      </div>

      {/* Message de statut */}
      {status.message && (
        <div className={`mb-3 p-2 rounded-lg text-center font-semibold text-sm ${status.color} ${status.bgColor}`}>
          {status.message}
        </div>
      )}

      {/* Section détails (affichage automatique selon le nombre) */}
      <KPIDetails
        kpiCode={kpi.code}
        count={saisie.valeur ?? 0}
        details={details}
        onChange={onDetailsChange}
      />

      {/* Commentaire */}
      <textarea
        value={saisie.commentaire}
        onChange={(e) => handleCommentChange(e.target.value)}
        placeholder="Commentaire (optionnel)"
        rows={2}
        className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-gvert focus:border-transparent resize-none mt-3"
      />

      {/* Modifié par */}
      {saisie.modifiePar && saisie.modifieLe && (
        <div className="mt-2 text-xs text-gray-500 italic">
          Modifié par {saisie.modifiePar} le{' '}
          {new Date(saisie.modifieLe).toLocaleDateString('fr-FR', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
          })}
        </div>
      )}
    </div>
  );
}
