import { useDevicePreference } from './RecordsContext';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { CAT_STYLES, CAT_STATE_WINDOWS, catStateForHour, type CatState, type CatStyle } from '../utils/catSchedule';

export { CAT_STYLES, CAT_STATE_WINDOWS, catStateForHour, type CatState, type CatStyle };

interface PixelCatContextValue {
    showCats: boolean;
    setShowCats: (v: boolean) => void;
    catStyle: CatStyle;
    setCatStyle: (v: CatStyle) => void;
    /** What the cats are up to right now — see CAT_STATE_WINDOWS in ../utils/catSchedule. */
    catState: CatState;
}

const PixelCatContext = createContext<PixelCatContextValue | null>(null);

export const usePixelCats = (): PixelCatContextValue => {
    const ctx = useContext(PixelCatContext);
    if (!ctx) throw new Error('usePixelCats must be used within PixelCatProvider');
    return ctx;
};

const SHOW_KEY = 'app-pixel-cats';
const STYLE_KEY = 'app-pixel-cat-style';

const catStateNow = (): CatState => catStateForHour(new Date().getHours());

export const PixelCatProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    // On by default — opting out is the deliberate act.
    const [showCats, setShowCats] = useDevicePreference(SHOW_KEY, raw => raw !== 'false');
    const [catStyle, setCatStyle] = useDevicePreference<CatStyle>(STYLE_KEY, raw =>
        CAT_STYLES.includes(raw as CatStyle) ? (raw as CatStyle) : 'flag',
    );

    // Polled rather than scheduled on the boundary: a tab left open all day has
    // to notice too, and nobody minds the cats changing over a minute late.
    const [catState, setCatState] = useState(catStateNow);
    useEffect(() => {
        const id = setInterval(() => setCatState(catStateNow()), 60_000);
        return () => clearInterval(id);
    }, []);

    return (
        <PixelCatContext.Provider value={{ showCats, setShowCats, catStyle, setCatStyle, catState }}>
            {children}
        </PixelCatContext.Provider>
    );
};
