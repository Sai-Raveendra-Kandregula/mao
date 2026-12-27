import { FocusContext, useFocusable } from "#lib/spatial-navigation";
import { useIsWebOS } from "#lib/platform";
import { useMaoScrollArea } from "./mao-scrollarea";
import { cn } from "cn";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
    Children,
    createContext,
    isValidElement,
    useCallback,
    useContext,
    useEffect,
    useMemo,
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
    autoSizeChildren?: boolean;
}

function getResponsiveCardWidth(): number {
    if (typeof window === "undefined") return 216;
    const w = window.innerWidth;
    const rootFontSize =
        parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const rem = rootFontSize / 16;
    if (w >= 1536) return Math.round(240 * rem); // 2xl:w-60 (15rem)
    if (w >= 1024) return Math.round(216 * rem); // lg:w-54 (13.5rem)
    if (w >= 768) return Math.round(192 * rem);  // md:w-48 (12rem)
    if (w >= 640) return Math.round(176 * rem);  // sm:w-44 (11rem)
    return Math.round(144 * rem);                // w-36 (9rem)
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
    const offsetListenerRef = useRef<
        ((offset: number, isScrolling: boolean) => void) | null
    >(null);

    const [scrollState, setScrollState] = useState({ canLeft: false, canRight: false });
    const [cardWidth, setCardWidth] = useState(getResponsiveCardWidth);

    const childArray = useMemo(() => Children.toArray(children), [children]);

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
    const gap = 24; // Matches Tailwind gap-6

    const virtualizer = useVirtualizer({
        count: childArray.length,
        horizontal: true,
        overscan: 3, // 3 cards buffered to the left, 3 to the right
        gap,
        getScrollElement: () => windowRef.current,
        estimateSize: () => cardWidth,
        getItemKey: (index) => {
            const child = childArray[index];
            return isValidElement(child) && child.key != null ? child.key : index;
        },
        observeElementOffset: (_instance, cb) => {
            offsetListenerRef.current = cb;
            cb(currentOffsetRef.current, false);
            return () => {
                offsetListenerRef.current = null;
            };
        },
        scrollToFn: () => {
            // Handled via translate3d in applyOffset / scrollToElement
        },
    });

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

    const notifyOffset = useCallback(
        (clamped: number, maxScroll: number) => {
            currentOffsetRef.current = clamped;
            if (windowRef.current) {
                windowRef.current.dataset.carouselOffset = String(Math.round(clamped));
            }
            offsetListenerRef.current?.(clamped, false);
            syncButtonState(clamped, maxScroll);
        },
        [syncButtonState, windowRef]
    );

    const applyOffset = useCallback(
        (nextOffset: number, instant = false) => {
            const container = containerRef.current;
            if (!container) return;

            const { maxScroll } = metricsRef.current;
            const clamped = Math.max(0, Math.min(nextOffset, maxScroll));

            const targetTransition = instant
                ? "none"
                : "transform 160ms cubic-bezier(0.2, 0, 0, 1)";
            if (container.style.transition !== targetTransition) {
                container.style.transition = targetTransition;
            }
            container.style.transform = `translate3d(${-clamped}px, 0, 0)`;

            notifyOffset(clamped, maxScroll);
        },
        [notifyOffset]
    );

    const measureContainer = useCallback(() => {
        const win = windowRef.current;
        const container = containerRef.current;
        if (!win) return;

        const styles = getComputedStyle(win);
        const padLeft = parseFloat(styles.paddingLeft) || 0;
        const padRight = parseFloat(styles.paddingRight) || 0;

        const windowWidth = win.clientWidth - padLeft - padRight;
        const estimatedTotal = virtualizer.getTotalSize();
        const actualTotal = container ? container.scrollWidth : 0;
        const totalSize = Math.max(estimatedTotal, actualTotal);
        const maxScroll = Math.max(0, totalSize - windowWidth);

        metricsRef.current = { windowWidth, maxScroll };
        syncButtonState(currentOffsetRef.current, maxScroll);
    }, [syncButtonState, virtualizer, windowRef]);

    // Pre-warm GPU layer at mount
    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;
        container.style.transition = "transform 110ms cubic-bezier(0.2, 0, 0, 1)";
        container.style.transform = "translate3d(0, 0, 0)";
    }, []);

    // Track breakpoint changes for auto-sized cards
    useEffect(() => {
        const handleResize = () => {
            const next = getResponsiveCardWidth();
            setCardWidth((prev) => (prev === next ? prev : next));
        };
        window.addEventListener("resize", handleResize);
        return () => window.removeEventListener("resize", handleResize);
    }, []);

    // Re-measure when cardWidth or child count changes
    useEffect(() => {
        virtualizer.measure();
        measureContainer();
    }, [cardWidth, childArray.length, measureContainer, virtualizer]);

    const scrollToElement = useCallback(
        (el: HTMLElement | null, instant = false) => {
            const win = windowRef.current;
            const container = containerRef.current;
            if (!win || !container || !el) return;

            if (win.scrollLeft !== 0) {
                win.scrollLeft = 0;
            }

            activeElementRef.current = el;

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

            if (!autoSizeChildren || metricsRef.current.windowWidth === 0) {
                measureContainer();
            }

            const { windowWidth, maxScroll } = metricsRef.current;
            if (windowWidth <= 0) return;

            const wrapper = el.closest<HTMLElement>("[data-carousel-item]") ?? el;
            const itemLeft = wrapper.offsetLeft;
            const itemWidth = wrapper.offsetWidth;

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

            const targetTransition = instant
                ? "none"
                : "transform 110ms cubic-bezier(0.2, 0, 0, 1)";
            if (container.style.transition !== targetTransition) {
                container.style.transition = targetTransition;
            }
            container.style.transform = `translate3d(${-targetOffset}px, 0, 0)`;

            notifyOffset(targetOffset, maxScroll);
        },
        [align, autoSizeChildren, edgePadding, maoScroll, measureContainer, notifyOffset, windowRef]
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
        if (!win || typeof ResizeObserver === "undefined") return;

        let prevWindowWidth = win.clientWidth;

        const observer = new ResizeObserver(() => {
            const nextWindowWidth = win.clientWidth;
            measureContainer();

            if (nextWindowWidth !== prevWindowWidth) {
                prevWindowWidth = nextWindowWidth;
                if (activeElementRef.current) {
                    scrollToElement(activeElementRef.current, true);
                }
            } else {
                const { maxScroll } = metricsRef.current;
                if (currentOffsetRef.current > maxScroll) {
                    applyOffset(maxScroll, true);
                }
            }
        });
        observer.observe(win);
        if (container) observer.observe(container);

        return () => observer.disconnect();
    }, [applyOffset, measureContainer, scrollToElement, windowRef]);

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

    // Restore horizontal offset immediately when focus-memory restores a route
    useEffect(() => {
        const win = windowRef.current;
        if (!win) return;

        const handleRestore = (e: Event) => {
            const offset = (e as CustomEvent<{ offset?: number }>).detail?.offset;
            if (typeof offset !== "number" || !Number.isFinite(offset)) return;
            if (metricsRef.current.windowWidth === 0 || metricsRef.current.maxScroll === 0) {
                measureContainer();
            }
            applyOffset(offset, true);
        };

        win.addEventListener("mao:carousel-restore", handleRestore);
        return () => win.removeEventListener("mao:carousel-restore", handleRestore);
    }, [applyOffset, measureContainer, windowRef]);

    const virtualItems = virtualizer.getVirtualItems();
    const totalSize = virtualizer.getTotalSize();
    const paddingLeft = virtualItems.length > 0 ? virtualItems[0]!.start : 0;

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
                        style={totalSize > 0 ? { width: `${totalSize}px` } : undefined}
                        className={cn(
                            "relative flex w-max min-w-full flex-nowrap items-stretch transform-gpu will-change-transform",
                            autoSizeChildren ? "min-h-full" : "h-full min-h-0",
                            windowRef.current && totalSize > windowRef.current.clientWidth
                                ? "justify-start"
                                : containerClassName
                        )}
                    >
                        {paddingLeft > 0 && (
                            <div
                                aria-hidden="true"
                                style={{ width: `${paddingLeft}px`, flexShrink: 0 }}
                            />
                        )}

                        <div
                            className={cn(
                                "flex flex-nowrap items-stretch",
                                !autoSizeChildren && "h-full min-h-0"
                            )}
                            style={{ gap: `${gap}px` }}
                        >
                            {virtualItems.map((virtualItem) => (
                                <div
                                    key={virtualItem.key}
                                    data-index={virtualItem.index}
                                    data-carousel-item={virtualItem.index}
                                    ref={autoSizeChildren ? undefined : virtualizer.measureElement}
                                    style={
                                        autoSizeChildren
                                            ? { width: `${virtualItem.size}px` }
                                            : undefined
                                    }
                                    className={cn(
                                        "shrink-0",
                                        autoSizeChildren ? "*:w-full" : "h-full min-h-0 *:h-full *:min-h-0"
                                    )}
                                >
                                    {childArray[virtualItem.index]}
                                </div>
                            ))}
                        </div>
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