import React, { useId } from 'react';
import { CAT_VIEW_H, CAT_VIEW_W, type CatState, type CatStyle } from '../utils/catSchedule';

export type CatPose = 'donut' | 'loaf';

interface CatPalette {
    ink: string;
    feature: string;
    ambient: string;
    base: string;
    shade: string;
    ear: string;
    earInner: string;
    tail: string;
    blush: string;
    quilt: string;
    quiltFold: string;
    yarn: string;
    fish: string;
    fishFin: string;
    isFlag: boolean;
}

const BASE_PROPS = {
    ink: 'var(--cat-ink)',
    feature: 'var(--cat-feature)',
    ambient: 'var(--cat-ambient-ink)',
    earInner: 'var(--cat-blush)',
    blush: 'var(--cat-blush)',
    quilt: 'var(--cat-quilt)',
    quiltFold: 'var(--cat-quilt-fold)',
    yarn: 'var(--cat-yarn)',
    fish: 'var(--cat-fish)',
    fishFin: 'var(--cat-fish-fin)',
} as const;

function paletteFor(style: CatStyle): CatPalette {
    if (style === 'blue') {
        return {
            ...BASE_PROPS,
            base: 'var(--cat-blue)',
            shade: 'var(--cat-blue-shade)',
            ear: 'var(--cat-blue)',
            tail: 'var(--cat-blue-shade)',
            isFlag: false,
        };
    }
    if (style === 'pink') {
        return {
            ...BASE_PROPS,
            base: 'var(--cat-pink)',
            shade: 'var(--cat-pink-shade)',
            ear: 'var(--cat-pink)',
            tail: 'var(--cat-pink-shade)',
            isFlag: false,
        };
    }
    if (style === 'ink') {
        return {
            ink: 'var(--cat-theme-ink)',
            feature: 'var(--cat-theme-ink)',
            ambient: 'var(--cat-theme-ink)',
            base: 'var(--cat-theme-wash)',
            shade: 'var(--cat-theme-shade)',
            ear: 'var(--cat-theme-wash)',
            earInner: 'var(--cat-theme-shade)',
            tail: 'var(--cat-theme-shade)',
            blush: 'var(--cat-theme-shade)',
            quilt: 'var(--cat-theme-quilt)',
            quiltFold: 'var(--cat-theme-quilt-fold)',
            yarn: 'var(--cat-theme-shade)',
            fish: 'var(--cat-theme-wash)',
            fishFin: 'var(--cat-theme-shade)',
            isFlag: false,
        };
    }
    return {
        ...BASE_PROPS,
        base: 'var(--cat-white)',
        shade: 'var(--cat-blue-shade)',
        ear: 'var(--cat-blue)',
        tail: 'var(--cat-pink-shade)',
        isFlag: true,
    };
}

interface PoseSpec {
    clip: string;
    stroke: string;
    ground: string;
    breatheOrigin: string;
    tail: string;
    tailOrigin: string;
    rightEarInner: string;
    leftEarFill: string;
    leftEarStroke: string;
    leftEarInner: string;
    leftEarOrigin: string;
    haunch?: string;
    eyes: [number, number, number];
    mouth: [number, number];
    blush: { leftX: number; rightX: number; y: number; rx: number; ry: number };
    whiskers: string;
    paws: { cx: number; cy: number; rx: number; ry: number; toe: string; role: 'left' | 'right' | 'single' }[];
    groomPaw: { cx: number; cy: number; rot: number; origin: string; toe: string };
    eatFish: [number, number];
    yarn: [number, number];
    waitFish: [number, number];
    waitDots: [number, number, number, number];
    zzz: [number, number];
    quiltFull: [string, string, string];
    quiltLow: [string, string];
}

const POSE_SPEC: Record<CatPose, PoseSpec> = {
    donut: {
        clip: 'M35.8 19.6C40.4 18.6 45.6 18.6 50.2 19.6 53.8 14.4 58.8 10.6 62.2 11.4 64.4 14.8 64 20.6 62 25.4 69.4 30.2 74 38.4 73.4 46.8 72.8 54.6 66.2 59.8 55.8 60.4 47.4 61 38.6 61 30.2 60.4 19.8 59.8 13.2 54.6 12.6 46.8 12 38.4 16.6 30.2 24 25.4 22 20.6 21.8 14.6 24.4 11.4 27.8 10.8 32.6 14.6 35.8 19.6Z',
        stroke: 'M35.8 19.6C40.4 18.6 45.6 18.6 50.2 19.6 53.8 14.4 58.8 10.6 62.2 11.4 64.4 14.8 64 20.6 62 25.4 69.4 30.2 74 38.4 73.4 46.8 72.8 54.6 66.2 59.8 55.8 60.4 47.4 61 38.6 61 30.2 60.4 19.8 59.8 13.2 54.6 12.6 46.8 12 38.4 16.6 30.2 24 25.4',
        ground: 'M10 63.4C30 62.4 62 63.8 86 62.6',
        breatheOrigin: '43px 60px',
        tail: 'M68.5 51.4C78.2 52.2 85.4 48.2 87.2 40.6 88 37.2 86.8 34.4 89.2 33.4 91.6 32.4 94.4 35 94 40.6 93.2 50.4 84 58 68 57.6Z',
        tailOrigin: '70px 54px',
        rightEarInner:
            'M54 19.8C56.2 16.4 59.2 14.4 60.8 15 61.6 16.8 61.2 20.2 59.6 22.8 57.6 21.4 55.8 20.4 54 19.8Z',
        leftEarFill:
            'M23.6 26.2C21.8 21 21.8 14.6 24.4 11.4 27.8 10.8 32.6 14.6 36.2 19.8 32.2 21.6 27.4 23.8 23.6 26.2Z',
        leftEarStroke: 'M24 25.4C22 20.6 21.8 14.6 24.4 11.4 27.8 10.8 32.6 14.6 35.8 19.6',
        leftEarInner:
            'M26.2 22.8C24.8 20.2 24.6 16.8 25.6 15 27.2 14.4 30.2 16.6 32.2 19.8 30.2 20.4 28.2 21.4 26.2 22.8Z',
        leftEarOrigin: '30px 23px',
        eyes: [33.5, 52.5, 34.5],
        mouth: [43, 39.8],
        blush: { leftX: 25.5, rightX: 60.5, y: 38.6, rx: 3.3, ry: 1.85 },
        whiskers:
            'M11.4 35.8C14.8 35.4 17.8 35.9 20.4 36.6M11.8 40.4C15 39.8 17.8 39.6 20.4 39.8M65.6 36.6C68.2 35.9 71.2 35.4 74.6 35.8M65.6 39.8C68.2 39.6 71 39.8 74.2 40.4',
        paws: [
            { cx: 34, cy: 57.8, rx: 5.6, ry: 3.5, toe: 'M33.8 58.2V60.8', role: 'left' },
            { cx: 52, cy: 57.8, rx: 5.6, ry: 3.5, toe: 'M52.2 58.2V60.8', role: 'right' },
        ],
        groomPaw: {
            cx: 28,
            cy: 43.2,
            rot: -26,
            origin: '30px 48px',
            toe: 'M26.6 40.6L28 42.6M29.4 40.4L30.2 42.4',
        },
        eatFish: [32, 40.4],
        yarn: [12.4, 54.2],
        waitFish: [77.5, 7.4],
        waitDots: [69.5, 22.4, 74.2, 18.6],
        zzz: [77, 10],
        quiltFull: [
            // Puffy draped duvet tucked snugly right up to the sleepy chin/cheeks and flowing gently onto the bed
            'M8.2 44.6C16 40.6 29 39.2 43 39.2 57 39.2 70 40.6 77.8 44.6 80.2 50.8 79.4 57.6 74.6 60.8 59 62.2 27 62.2 11.4 60.8 6.6 57.6 5.8 50.8 8.2 44.6Z',
            // Soft rolled-over top cuff hugging under the chin
            'M8.6 44.4C16.8 40.4 29.4 39 43 39 56.6 39 69.2 40.4 77.4 44.4 76.2 48.2 74.2 50 71.2 50.6 56.4 47.4 29.6 47.4 14.8 50.6 11.8 50 9.8 48.2 8.6 44.4Z',
            // Gentle quilted drape stitching across the puffy duvet
            'M18 55.4C31 53.8 55 53.8 68 55.4',
        ],
        quiltLow: [
            // Loose rumpled duvet pushed down to the lower lap after waking up, draping onto the bed either side
            'M7.8 52.8C18 48.8 31 50.6 43 49.6 55 48.6 68 50.4 78.2 52.8 79.4 56.8 77.6 59.8 73.2 61 58 62 28 62 12.8 61 8.4 59.8 6.6 56.8 7.8 52.8Z',
            // Soft rumpled top cuff fold across the lap
            'M9.4 52.4C19 48.8 31 50.6 43 49.6 55 48.6 67 50.2 76.6 52.4 75.4 54.8 73.6 55.8 71.2 56.2 57 54 29 54.4 14.8 56.2 12.4 55.8 10.6 54.8 9.4 52.4Z',
        ],
    },
    loaf: {
        clip: 'M27.6 18.8C31.4 17.9 35.8 18 39.8 19 42.8 13.8 47.4 10.4 50.6 11.4 52.6 14.8 52.2 20.4 49.8 25.2 56.8 23.6 66.8 23.8 74.8 27.8 82.8 31.8 86.2 39.8 85.4 49.2 84.6 55.6 79.2 59.8 69.8 60.4 56 61.2 40 61.2 26.8 60.2 19 59.4 15.2 54.4 15.8 47.2 16.2 42.6 18.2 38.8 17.4 34 16.8 30.2 17.8 26.6 19.8 24 18.2 19 18.8 13.4 21.4 11 24.4 10.8 26.4 14.6 27.6 18.8Z',
        stroke: 'M27.6 18.8C31.4 17.9 35.8 18 39.8 19 42.8 13.8 47.4 10.4 50.6 11.4 52.6 14.8 52.2 20.4 49.8 25.2 56.8 23.6 66.8 23.8 74.8 27.8 82.8 31.8 86.2 39.8 85.4 49.2 84.6 55.6 79.2 59.8 69.8 60.4 56 61.2 40 61.2 26.8 60.2 19 59.4 15.2 54.4 15.8 47.2 16.2 42.6 18.2 38.8 17.4 34 16.8 30.2 17.8 26.6 19.8 24',
        ground: 'M12 63.4C34 62.4 68 63.8 92 62.6',
        breatheOrigin: '52px 60px',
        tail: 'M82 50.8C89 50.6 93.4 46.2 93.6 39.6 93.8 36.2 92.6 33.8 94.8 33 97.2 32.2 99.6 35 99 40.6 98.2 50 90.6 57.4 80.8 56.8Z',
        tailOrigin: '83px 52px',
        rightEarInner: 'M43 19.6C45 16.4 47.6 14.4 49.2 15 49.8 16.8 49.4 20 48 22.4 46.2 21 44.6 20.2 43 19.6Z',
        leftEarFill: 'M19.4 24.8C18 19.6 18.8 13.4 21.4 11 24.4 10.8 26.4 14.6 28 19.2 25.2 20.6 22 22.4 19.4 24.8Z',
        leftEarStroke: 'M19.8 24C18.2 19 18.8 13.4 21.4 11 24.4 10.8 26.4 14.6 27.6 18.8',
        leftEarInner:
            'M21.2 21.8C20.2 19.4 20.4 16.2 21.8 14.6 23.2 14.4 24.8 16.6 25.8 19.4 24.2 20 22.6 20.8 21.2 21.8Z',
        leftEarOrigin: '24px 21px',
        haunch: 'M59.5 49.2C63 45.2 70 45.2 73.6 49.8',
        eyes: [25.5, 40, 33.6],
        mouth: [32.4, 38.8],
        blush: { leftX: 20.6, rightX: 45.2, y: 37.6, rx: 2.8, ry: 1.65 },
        whiskers:
            'M10.2 35C12.8 34.8 15.2 35.2 17.4 35.8M10.6 39.2C13.2 38.8 15.4 38.8 17.4 39M48 36.2C50.4 35.6 52.8 35.4 55.2 35.8M48 39.2C50.2 39.2 52.4 39.4 54.6 40',
        paws: [{ cx: 28.5, cy: 57.6, rx: 6.4, ry: 3.5, toe: 'M26.2 58.2V60.6', role: 'single' }],
        groomPaw: {
            cx: 23.4,
            cy: 42.4,
            rot: -22,
            origin: '25px 47px',
            toe: 'M22 39.8L23.2 41.8M24.6 39.6L25.4 41.6',
        },
        eatFish: [15.5, 39.4],
        yarn: [10.8, 54.2],
        waitFish: [70.5, 6.6],
        waitDots: [60.5, 20.2, 65.8, 16.4],
        zzz: [66, 7],
        quiltFull: [
            // Puffy duvet draped right over the entire arched loaf back from behind the cheek down to the bed
            'M39.8 26.8C53 21.8 71.5 22.8 83.2 30.8 89.2 36.8 90.2 49.8 85.4 59.6 72 62 51 62 37.2 60.6 34.4 52 35.6 36.4 39.8 26.8Z',
            // Plush curved top cuff tucked snugly right behind the sleeping head
            'M39.6 26.8C43.2 25.4 46.6 24.8 49.2 24.8 45.6 35.6 44.8 49.6 47.4 60.8 43.2 60.9 39.8 60.8 37.2 60.4 34.4 51.8 35.6 36.4 39.6 26.8Z',
            // Soft curved quilt stitching following the domed back
            'M54.5 39.6C64 38.2 73.5 39.6 81.2 43.6M53.5 50.2C63.5 49.2 73.5 49.8 81.8 52',
        ],
        quiltLow: [
            // Duvet slipped back off the shoulders, still draped OVER the back half / haunch of the loaf
            'M59.2 24.4C69.5 23.6 78.8 27.6 84.6 34.4 89.2 40.6 89.8 51.2 85.4 59.6 75 61.8 61 61.8 51.2 60.6 49.8 50.8 53.2 35.8 59.2 24.4Z',
            // Soft folded cuff draped diagonally back across the loaf's mid-back
            'M59.2 24.4C62.2 24.2 65 24.4 67.2 25 62.8 35.8 60.2 49.4 61 60.8 57.2 60.9 54 60.8 51.2 60.4 49.8 50.8 53.2 35.8 59.2 24.4Z',
        ],
    },
};

const FLAG_BANDS: readonly [number, number, string][] = [
    [8, 13, 'var(--cat-blue)'],
    [21, 9.5, 'var(--cat-pink)'],
    [30.5, 11.5, 'var(--cat-white)'],
    [42, 9.5, 'var(--cat-pink)'],
    [51.5, 12, 'var(--cat-blue)'],
];

const CatFish: React.FC<{ x: number; y: number; scale: number; stroke: string; palette: CatPalette }> = ({
    x,
    y,
    scale,
    stroke,
    palette,
}) => (
    <g transform={`translate(${x} ${y}) scale(${scale})`} stroke={stroke}>
        <path d="M15.6 5.4L21.8 1.5C20.8 4.4 20.8 6.6 21.8 9.5Z" fill={palette.fishFin} strokeWidth={2} />
        <path d="M1.4 5.5C3.8 1.2 11.4 0.8 16.2 5.4 11.6 10.2 3.8 9.8 1.4 5.5Z" fill={palette.fish} strokeWidth={2} />
        <path d="M9.6 3.5C8.4 4.8 8.4 6.2 9.6 7.5" fill="none" strokeWidth={1.6} />
        <circle cx={5.4} cy={5} r={1.15} fill={stroke} stroke="none" />
    </g>
);

export interface CompanionCatArtProps {
    pose: CatPose;
    state: CatState;
    style: CatStyle;
    size: number;
    className: string;
}

const CompanionCatArt: React.FC<CompanionCatArtProps> = ({ pose, state, style, size, className }) => {
    const uid = useId();
    const p = paletteFor(style);
    const spec = POSE_SPEC[pose];
    const sw = size <= 48 ? 2.8 : 2.4;
    const clipId = `cat-${uid.replace(/:/g, '')}`;

    const [lx, rx, ey] = spec.eyes;
    const [mx, my] = spec.mouth;
    const { blush } = spec;
    const [yx, yy] = spec.yarn;
    const [wx, wy] = spec.waitFish;
    const [d1x, d1y, d2x, d2y] = spec.waitDots;
    const [zx, zy] = spec.zzz;

    const droopy = state === 'waking' || state === 'winding';
    const closed = state === 'napping' || state === 'grooming' || state === 'asleep';
    const happy = state === 'eating';
    const open = !droopy && !closed && !happy;
    const tailMoving = state === 'alert' || state === 'playing' || state === 'grooming' || state === 'waiting';
    const breathing = state === 'napping' || state === 'winding' || state === 'asleep';
    const earTwitch = state !== 'asleep' && state !== 'napping';
    const hidePaws = state === 'asleep' || (pose === 'donut' && state === 'waking');
    const calmMouth = droopy || state === 'napping' || state === 'asleep';

    return (
        <svg
            viewBox={`0 0 ${CAT_VIEW_W} ${CAT_VIEW_H}`}
            width={size}
            height={Math.round((size * CAT_VIEW_H) / CAT_VIEW_W)}
            stroke={p.ink}
            strokeWidth={sw}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
            className={`shrink-0 overflow-visible ${className}`}
        >
            {p.isFlag && (
                <defs>
                    <clipPath id={clipId}>
                        <path d={spec.clip} />
                    </clipPath>
                </defs>
            )}

            {size >= 96 && <path d={spec.ground} fill="none" stroke="var(--cat-ground)" strokeWidth={1.6} />}

            <g className={tailMoving ? 'cat-tail-sway' : undefined} style={{ transformOrigin: spec.tailOrigin }}>
                <path d={spec.tail} fill={p.tail} />
            </g>

            <g className={breathing ? 'cat-breathe' : undefined} style={{ transformOrigin: spec.breatheOrigin }}>
                {p.isFlag ? (
                    <g clipPath={`url(#${clipId})`} stroke="none">
                        {FLAG_BANDS.map(([y, h, fill]) => (
                            <rect key={y} x={0} y={y} width={CAT_VIEW_W} height={h} fill={fill} />
                        ))}
                    </g>
                ) : (
                    <path d={spec.clip} fill={p.base} stroke="none" />
                )}

                <path d={spec.rightEarInner} fill={p.earInner} opacity={0.7} stroke="none" />
                {spec.haunch && state !== 'asleep' && (
                    <path d={spec.haunch} fill="none" strokeWidth={1.7} opacity={0.42} />
                )}
                <path d={spec.stroke} fill="none" />

                <g className={earTwitch ? 'cat-ear-twitch' : undefined} style={{ transformOrigin: spec.leftEarOrigin }}>
                    <path d={spec.leftEarFill} fill={p.ear} stroke="none" />
                    <path d={spec.leftEarInner} fill={p.earInner} opacity={0.7} stroke="none" />
                    <path d={spec.leftEarStroke} fill="none" />
                </g>

                <g className={happy ? 'cat-chew' : undefined}>
                    <ellipse
                        cx={blush.leftX}
                        cy={blush.y}
                        rx={blush.rx}
                        ry={blush.ry}
                        fill={p.blush}
                        opacity={0.45}
                        stroke="none"
                    />
                    <ellipse
                        cx={blush.rightX}
                        cy={blush.y}
                        rx={blush.rx}
                        ry={blush.ry}
                        fill={p.blush}
                        opacity={0.45}
                        stroke="none"
                    />
                    <path d={spec.whiskers} fill="none" stroke={p.ink} strokeWidth={1.6} opacity={0.72} />

                    {closed && (
                        <path
                            d={`M${lx - 3.3} ${ey - 0.3}C${lx - 1.6} ${ey + 2.4} ${lx + 1.6} ${ey + 2.4} ${lx + 3.3} ${ey - 0.3}M${rx - 3.3} ${ey - 0.3}C${rx - 1.6} ${ey + 2.4} ${rx + 1.6} ${ey + 2.4} ${rx + 3.3} ${ey - 0.3}`}
                            fill="none"
                            stroke={p.feature}
                            strokeWidth={2.2}
                        />
                    )}
                    {happy && (
                        <path
                            d={`M${lx - 3.4} ${ey + 1.1}C${lx - 1.7} ${ey - 2.1} ${lx + 1.7} ${ey - 2.1} ${lx + 3.4} ${ey + 1.1}M${rx - 3.4} ${ey + 1.1}C${rx - 1.7} ${ey - 2.1} ${rx + 1.7} ${ey - 2.1} ${rx + 3.4} ${ey + 1.1}`}
                            fill="none"
                            stroke={p.feature}
                            strokeWidth={2.3}
                        />
                    )}
                    {droopy && (
                        <g stroke={p.feature} fill="none">
                            <path
                                strokeWidth={2.2}
                                d={`M${lx - 3.4} ${ey - 0.2}C${lx - 1.4} ${ey + 0.8} ${lx + 1.4} ${ey + 0.8} ${lx + 3.4} ${ey - 0.2}M${rx - 3.4} ${ey - 0.2}C${rx - 1.4} ${ey + 0.8} ${rx + 1.4} ${ey + 0.8} ${rx + 3.4} ${ey - 0.2}`}
                            />
                            <circle cx={lx} cy={ey + 1.3} r={1.35} fill={p.feature} stroke="none" />
                            <circle cx={rx} cy={ey + 1.3} r={1.35} fill={p.feature} stroke="none" />
                        </g>
                    )}
                    {open && (
                        <g
                            className="cat-blink"
                            style={{ transformOrigin: `${(lx + rx) / 2}px ${ey}px` }}
                            stroke="none"
                        >
                            <circle cx={lx} cy={ey} r={2.55} fill={p.feature} />
                            <circle cx={rx} cy={ey} r={2.55} fill={p.feature} />
                            <circle cx={lx - 0.85} cy={ey - 0.85} r={0.85} fill="var(--cat-highlight)" />
                            <circle cx={rx - 0.85} cy={ey - 0.85} r={0.85} fill="var(--cat-highlight)" />
                        </g>
                    )}

                    {happy ? (
                        <CatFish x={spec.eatFish[0]} y={spec.eatFish[1]} scale={1.02} stroke={p.ink} palette={p} />
                    ) : (
                        <g stroke={p.feature}>
                            <path
                                d={`M${mx - 1.7} ${my - 2.6}C${mx - 0.6} ${my - 3.1} ${mx + 0.6} ${my - 3.1} ${mx + 1.7} ${my - 2.6} ${mx + 1.1} ${my - 1.4} ${mx + 0.4} ${my - 0.8} ${mx} ${my - 0.7} ${mx - 0.4} ${my - 0.8} ${mx - 1.1} ${my - 1.4} ${mx - 1.7} ${my - 2.6}Z`}
                                fill={p.blush}
                                strokeWidth={1.15}
                            />
                            <path
                                d={
                                    calmMouth
                                        ? `M${mx - 2.4} ${my + 1.2}C${mx - 0.9} ${my + 2.2} ${mx + 0.9} ${my + 2.2} ${mx + 2.4} ${my + 1.2}`
                                        : `M${mx - 4.3} ${my + 1}C${mx - 3.1} ${my + 2.9} ${mx - 0.9} ${my + 2.7} ${mx} ${my + 0.7} ${mx + 0.9} ${my + 2.7} ${mx + 3.1} ${my + 2.9} ${mx + 4.3} ${my + 1}`
                                }
                                fill="none"
                                strokeWidth={1.9}
                            />
                        </g>
                    )}
                </g>

                {!hidePaws &&
                    spec.paws.map(paw => {
                        const cls =
                            state === 'alert'
                                ? paw.role === 'single'
                                    ? 'cat-paw-stretch'
                                    : paw.role === 'left'
                                      ? 'cat-paw-left'
                                      : 'cat-paw-right'
                                : state === 'playing' && paw.role !== 'right'
                                  ? 'cat-paw-bat'
                                  : undefined;
                        return (
                            <g key={paw.cx} className={cls} style={{ transformOrigin: `${paw.cx}px ${paw.cy}px` }}>
                                <ellipse
                                    cx={paw.cx}
                                    cy={paw.cy}
                                    rx={paw.rx}
                                    ry={paw.ry}
                                    fill={p.shade}
                                    strokeWidth={sw * 0.92}
                                />
                                <path d={paw.toe} strokeWidth={1.5} opacity={0.75} />
                            </g>
                        );
                    })}

                {state === 'grooming' && (
                    <g className="cat-groom-paw" style={{ transformOrigin: spec.groomPaw.origin }}>
                        <ellipse
                            cx={spec.groomPaw.cx}
                            cy={spec.groomPaw.cy}
                            rx={4.5}
                            ry={5.3}
                            transform={`rotate(${spec.groomPaw.rot} ${spec.groomPaw.cx} ${spec.groomPaw.cy})`}
                            fill={p.shade}
                            strokeWidth={sw * 0.92}
                        />
                        <path d={spec.groomPaw.toe} strokeWidth={1.4} opacity={0.75} />
                    </g>
                )}

                {state === 'asleep' && (
                    <g>
                        <path d={spec.quiltFull[0]} fill={p.quilt} />
                        <path d={spec.quiltFull[1]} fill={p.quiltFold} strokeWidth={sw * 0.85} />
                        <path
                            d={spec.quiltFull[2]}
                            fill="none"
                            strokeWidth={1.5}
                            strokeDasharray="4 4"
                            opacity={0.45}
                        />
                    </g>
                )}

                {state === 'waking' && (
                    <g>
                        <path d={spec.quiltLow[0]} fill={p.quilt} />
                        <path d={spec.quiltLow[1]} fill={p.quiltFold} strokeWidth={sw * 0.85} />
                    </g>
                )}
            </g>

            {state === 'playing' && (
                <g>
                    <path
                        d={`M${yx - 5.2} ${yy + 5.6}C${yx - 9.2} ${yy + 5.8} ${yx - 10.5} ${yy + 2.6} ${yx - 7.8} ${yy + 1.4}`}
                        fill="none"
                        stroke={p.yarn}
                        strokeWidth={2}
                    />
                    <circle cx={yx} cy={yy} r={6.2} fill={p.yarn} strokeWidth={2.2} />
                    <path
                        d={`M${yx - 4.4} ${yy - 3}C${yx - 1} ${yy - 1} ${yx + 2.4} ${yy + 1.2} ${yx + 4.4} ${yy + 3.4}M${yx - 2.6} ${yy + 4.8}C${yx - 0.6} ${yy + 0.6} ${yx + 1.4} ${yy - 2.2} ${yx + 4.2} ${yy - 3.6}`}
                        fill="none"
                        strokeWidth={1.5}
                        opacity={0.72}
                    />
                </g>
            )}

            {state === 'waiting' && (
                <g className="cat-fish-float">
                    <circle cx={d1x} cy={d1y} r={1.6} fill={p.ambient} opacity={0.65} stroke="none" />
                    <circle cx={d2x} cy={d2y} r={2.2} fill={p.ambient} opacity={0.75} stroke="none" />
                    <CatFish x={wx} y={wy} scale={0.96} stroke={p.ambient} palette={p} />
                </g>
            )}

            {state === 'asleep' && (
                <g stroke="var(--cat-zzz)" fill="none">
                    <path
                        className="cat-zzz-1"
                        d={`M${zx} ${zy + 8}H${zx + 5.2}L${zx + 0.2} ${zy + 13.4}H${zx + 5.6}`}
                        strokeWidth={2}
                    />
                    <path
                        className="cat-zzz-2"
                        d={`M${zx + 8.6} ${zy}H${zx + 15.4}L${zx + 8.8} ${zy + 7.2}H${zx + 15.8}`}
                        strokeWidth={2.2}
                    />
                </g>
            )}
        </svg>
    );
};

export default CompanionCatArt;
