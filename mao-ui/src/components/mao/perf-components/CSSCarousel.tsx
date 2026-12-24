import { FocusContext, useFocusable } from "#lib/spatial-navigation";
import { useIsWebOS } from "#lib/platform";
import { useMaoScrollArea } from "./mao-scrollarea";
import { cn } from "cn";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
    type ReactNode,
} from "react";

interface MaoCarouselContextValue {
    scrollToElement: (el: HTMLElement | null, instant?: boolean) => void;
    shouldAllowArrowPress: (direction: string) => boolean;
}

const MaoCarouselContext = createContext<MaoCarouselContextValue | null>(null);

export function useMaoCarouselItem() {
    return useContext(MaoCarouselContext);
}

export interface MaoCarouselProps {
    id: string;
    windowClassName?: string;
    containerClassName?: string;
    edgePadding?: number;
    align?: "nearest" | "center";
    onArrowPress?: (direction: string) => boolean;
    children: ReactNode;
    autoSizeChildren ?: boolean
}

export function MaoCarousel({
    id,
    windowClassName,
    containerClassName,
    edgePadding = 48,
    align = "nearest",
    autoSizeChildren = true,
    onArrowPress,
    children,
}: MaoCarouselProps) {
    const isTV = useIsWebOS();
    const maoScroll = useMaoScrollArea();
    const containerRef = useRef<HTMLDivElement>(null);
    const currentOffsetRef = useRef(0);
    const activeElementRef = useRef<HTMLElement | null>(null);

    const [scrollState, setScrollState] = useState({ canLeft: false, canRight: false });

    const { ref: windowRef, focusKey } = useFocusable<HTMLDivElement>({
        focusKey: id,
        focusable: true,
        saveLastFocusedChild: true,
        trackChildren: true,
        onArrowPress,
        onFocus: () => {
            if (!windowRef.current) return;
            if (maoScroll) {
                maoScroll.scrollToElement(windowRef.current, { block: "center" });
            } else {
                windowRef.current.scrollIntoView({
                    behavior: "smooth",
                    block: "center",
                });
            }
        },
    });

    const lastHorizontalPressRef = useRef(0);
    const holdStartRef = useRef(0);
    const lastEventTimeRef = useRef(0);

    const shouldAllowArrowPress = useCallback((direction: string) => {
        if (direction === "left" || direction === "right") {
            const now = performance.now();

            // If there was a pause (> 250ms since the previous key event), reset the hold timer
            if (now - lastEventTimeRef.current > 250) {
                holdStartRef.current = now;
            }
            lastEventTimeRef.current = now;

            // Drop interval from 150ms to 100ms after holding continuously for > 2s
            const interval = now - holdStartRef.current > 2000 ? 100 : 150;

            if (now - lastHorizontalPressRef.current < interval) {
                return false;
            }
            lastHorizontalPressRef.current = now;
        }
        return true;
    }, []);

    const metricsRef = useRef({ windowWidth: 0, maxScroll: 0 });

    const syncButtonState = useCallback(
        (offset: number, maxScroll: number) => {
            if (isTV) return;
            const canLeft = offset > 1;
            const canRight = offset < maxScroll - 1;
            setScrollState((prev) =>
                prev.canLeft === canLeft && prev.canRight === canRight
                    ? prev
                    : { canLeft, canRight }
            );
        },
        [isTV]
    );

    const applyOffset = useCallback(
        (nextOffset: number, instant = false) => {
            const container = containerRef.current;
            if (!container) return;

            const { maxScroll } = metricsRef.current;
            const clamped = Math.max(0, Math.min(nextOffset, maxScroll));
            currentOffsetRef.current = clamped;

            container.style.transition = instant
                ? "none"
                : "transform 160ms cubic-bezier(0.2, 0, 0, 1)";
            container.style.transform = `translate3d(${-clamped}px, 0, 0)`;

            syncButtonState(clamped, maxScroll);
        },
        [syncButtonState]
    );

    const measureContainer = useCallback(() => {
        const win = windowRef.current;
        const container = containerRef.current;
        if (!win || !container) return;

        const styles = getComputedStyle(win);
        const padLeft = parseFloat(styles.paddingLeft) || 0;
        const padRight = parseFloat(styles.paddingRight) || 0;

        const windowWidth = win.clientWidth - padLeft - padRight;
        const maxScroll = Math.max(0, container.scrollWidth - windowWidth);

        metricsRef.current = { windowWidth, maxScroll };
        syncButtonState(currentOffsetRef.current, maxScroll);
    }, [syncButtonState, windowRef]);

    const scrollToElement = useCallback(
        (el: HTMLElement | null, instant = false) => {
            const win = windowRef.current;
            const container = containerRef.current;
            if (!win || !container || !el) return;

            // Ensure native scrollLeft never stacks on top of translate3d
            if (win.scrollLeft !== 0) {
                win.scrollLeft = 0;
            }

            activeElementRef.current = el;

            if (metricsRef.current.windowWidth === 0) {
                measureContainer();
            }

            const { windowWidth, maxScroll } = metricsRef.current;
            if (windowWidth <= 0) return;

            const itemLeft = el.offsetLeft - container.offsetLeft;
            const itemWidth = el.offsetWidth;

            let targetOffset = currentOffsetRef.current;

            if (align === "center") {
                targetOffset = itemLeft - (windowWidth - itemWidth) / 2;
            } else {
                const visibleLeft = targetOffset + edgePadding;
                const visibleRight = targetOffset + windowWidth - edgePadding;

                if (itemLeft < visibleLeft) {
                    targetOffset = itemLeft - edgePadding;
                } else if (itemLeft + itemWidth > visibleRight) {
                    targetOffset = itemLeft + itemWidth - (windowWidth - edgePadding);
                }
            }

            targetOffset = Math.max(0, Math.min(targetOffset, maxScroll));
            currentOffsetRef.current = targetOffset;

            container.style.transition = instant
                ? "none"
                : "transform 110ms cubic-bezier(0.2, 0, 0, 1)";
            container.style.transform = `translate3d(${-targetOffset}px, 0, 0)`;

            syncButtonState(targetOffset, maxScroll);

            if (!instant) {
                if (maoScroll) {
                    maoScroll.scrollToElement(win, { block: "center" });
                } else {
                    win.scrollIntoView({
                        behavior: "smooth",
                        block: "center",
                    });
                }
            }
        },
        [align, edgePadding, maoScroll, measureContainer, syncButtonState, windowRef]
    );

    const stepScroll = useCallback(
        (direction: -1 | 1) => {
            if (metricsRef.current.windowWidth === 0) {
                measureContainer();
            }
            const step = Math.max(200, metricsRef.current.windowWidth * 0.8);
            applyOffset(currentOffsetRef.current + direction * step);
        },
        [applyOffset, measureContainer]
    );

    useEffect(() => {
        measureContainer();
        const win = windowRef.current;
        const container = containerRef.current;
        if (!win || !container || typeof ResizeObserver === "undefined") return;

        const observer = new ResizeObserver(() => {
            measureContainer();
            if (activeElementRef.current) {
                scrollToElement(activeElementRef.current, true);
            }
        });
        observer.observe(win);
        observer.observe(container);

        return () => observer.disconnect();
    }, [measureContainer, scrollToElement, windowRef]);

    // Simulated horizontal wheel/trackpad scrolling on non-TV only
    useEffect(() => {
        if (isTV) return;
        const win = windowRef.current;
        if (!win) return;

        const handleWheel = (e: WheelEvent) => {
            const delta =
                Math.abs(e.deltaX) > Math.abs(e.deltaY)
                    ? e.deltaX
                    : e.shiftKey
                      ? e.deltaY
                      : 0;

            if (delta === 0) return;

            if (metricsRef.current.windowWidth === 0) {
                measureContainer();
            }
            const { maxScroll } = metricsRef.current;
            if (maxScroll <= 0) return;

            const next = Math.max(0, Math.min(currentOffsetRef.current + delta, maxScroll));
            if (next !== currentOffsetRef.current) {
                e.preventDefault();
                applyOffset(next, true);
            }
        };

        win.addEventListener("wheel", handleWheel, { passive: false });
        return () => win.removeEventListener("wheel", handleWheel);
    }, [applyOffset, isTV, measureContainer, windowRef]);

    return (
        <FocusContext.Provider value={focusKey}>
            <MaoCarouselContext.Provider value={{ scrollToElement, shouldAllowArrowPress }}>
                <div
                    ref={windowRef}
                    id={id}
                    data-carousel-role="window"
                    onScroll={(e) => {
                        if (e.currentTarget.scrollLeft !== 0) {
                            e.currentTarget.scrollLeft = 0;
                        }
                    }}
                    className={cn(
                        "group/carousel relative w-full overflow-clip -mx-10 px-10 py-4 contain-layout",
                        windowClassName
                    )}
                >
                    <div
                        ref={containerRef}
                        data-carousel-role="item-container"
                        className={cn(
                            "flex min-w-full w-max flex-nowrap items-stretch gap-6 transform-gpu will-change-transform",
                            "*:shrink-0",
                            autoSizeChildren && "*:w-36 sm:*:w-44 md:*:w-48 lg:*:w-54 2xl:*:w-60",
                            containerClassName
                        )}
                    >
                        {children}
                    </div>

                    {!isTV && scrollState.canLeft && (
                        <button
                            type="button"
                            tabIndex={-1}
                            aria-label="Scroll left"
                            onClick={() => stepScroll(-1)}
                            className="absolute top-1/2 left-2 z-10 flex size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-zinc-700/80 bg-zinc-950/85 text-white opacity-0 shadow-lg backdrop-blur-sm transition-opacity duration-150 hover:bg-zinc-800 group-hover/carousel:opacity-100"
                        >
                            <ChevronLeft className="size-5" />
                        </button>
                    )}

                    {!isTV && scrollState.canRight && (
                        <button
                            type="button"
                            tabIndex={-1}
                            aria-label="Scroll right"
                            onClick={() => stepScroll(1)}
                            className="absolute top-1/2 right-2 z-10 flex size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-zinc-700/80 bg-zinc-950/85 text-white opacity-0 shadow-lg backdrop-blur-sm transition-opacity duration-150 hover:bg-zinc-800 group-hover/carousel:opacity-100"
                        >
                            <ChevronRight className="size-5" />
                        </button>
                    )}
                </div>
            </MaoCarouselContext.Provider>
        </FocusContext.Provider>
    );
}