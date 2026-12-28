import { useState } from 'react';
import { Coffee, IceCreamBowl, Utensils } from 'lucide-react';
import { KitchenStation } from '../../types/restaurant.ts';

interface FoodVisualProps {
  name: string;
  imageUrl?: string;
  station: KitchenStation;
  className?: string;
}

const STATION_STYLES: Record<KitchenStation, { bg: string; fg: string; label: string }> = {
  [KitchenStation.TANDOOR]: { bg: 'from-amber-900 via-orange-900 to-zinc-900', fg: 'text-orange-100', label: 'Clay Oven' },
  [KitchenStation.MAIN]: { bg: 'from-stone-800 via-amber-950 to-zinc-900', fg: 'text-amber-100', label: 'Signature Curry' },
  [KitchenStation.CHINESE]: { bg: 'from-zinc-800 via-stone-800 to-zinc-950', fg: 'text-amber-200', label: 'Wok Flame' },
  [KitchenStation.PIZZA]: { bg: 'from-orange-950 via-stone-900 to-zinc-900', fg: 'text-orange-100', label: 'Stone Oven' },
  [KitchenStation.BEVERAGE]: { bg: 'from-stone-900 via-amber-950 to-stone-950', fg: 'text-amber-200', label: 'Bar & Brew' },
  [KitchenStation.DESSERT]: { bg: 'from-amber-950 via-stone-900 to-zinc-950', fg: 'text-orange-200', label: 'Sweet House' },
};

export function FoodVisual({ name, imageUrl, station, className = '' }: FoodVisualProps) {
  const [failed, setFailed] = useState(false);
  const style = STATION_STYLES[station] || STATION_STYLES[KitchenStation.MAIN];

  if (imageUrl && !failed) {
    return (
      <img
        src={imageUrl}
        alt={name}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`w-full h-full object-cover ${className}`}
      />
    );
  }

  const Icon =
    station === KitchenStation.BEVERAGE
      ? Coffee
      : station === KitchenStation.DESSERT
        ? IceCreamBowl
        : Utensils;

  return (
    <div
      className={`w-full h-full bg-gradient-to-br ${style.bg} ${style.fg} flex flex-col items-center justify-center p-4 text-center ${className}`}
    >
      <Icon className="w-7 h-7 opacity-85 mb-2" strokeWidth={1.6} />
      <span className="text-[11px] font-medium tracking-wide opacity-80">{style.label}</span>
    </div>
  );
}
