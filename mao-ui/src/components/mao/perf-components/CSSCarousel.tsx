import { FocusContext, useFocusable } from "#lib/spatial-navigation";
import { cn } from "cn";
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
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
    children: ReactNode;
}

export function MaoCarousel({
    id,
    windowClassName,
    containerClassName,
    edgePadding = 48,
    children,
}: MaoCarouselProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const currentOffsetRef = useRef(0);
    const activeElementRef = useRef<HTMLElement | null>(null);

    const { ref: windowRef, focusKey } = useFocusable<HTMLDivElement>({
        focusKey: id,
        focusable: true,
        saveLastFocusedChild: true,
        trackChildren: true,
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
    }, [windowRef]);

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
            const visibleLeft = targetOffset + edgePadding;
            const visibleRight = targetOffset + windowWidth - edgePadding;

            if (itemLeft < visibleLeft) {
                targetOffset = itemLeft - edgePadding;
            } else if (itemLeft + itemWidth > visibleRight) {
                targetOffset = itemLeft + itemWidth - (windowWidth - edgePadding);
            }

            targetOffset = Math.max(0, Math.min(targetOffset, maxScroll));
            currentOffsetRef.current = targetOffset;

            container.style.transition = instant
                ? "none"
                : "transform 110ms cubic-bezier(0.2, 0, 0, 1)";
            container.style.transform = `translate3d(${-targetOffset}px, 0, 0)`;
        },
        [edgePadding, measureContainer, windowRef]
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
                        "relative w-full overflow-hidden overflow-clip -mx-10 px-10 py-4",
                        windowClassName
                    )}
                >
                    <div
                        ref={containerRef}
                        data-carousel-role="item-container"
                        className={cn(
                            "flex min-w-full w-max flex-nowrap items-stretch gap-6 transform-gpu will-change-transform",
                            "*:shrink-0 *:w-36 sm:*:w-44 md:*:w-48 lg:*:w-54 2xl:*:w-60",
                            containerClassName
                        )}
                    >
                        {children}
                    </div>
                </div>
            </MaoCarouselContext.Provider>
        </FocusContext.Provider>
    );
}