import { ScrollArea } from "#components/ui/scroll-area";
import { dispatchMaoEvent, onMaoEvent } from "#lib/events";
import { useIsWebOS } from "#lib/platform";
import { cn } from "cn";
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    type ReactNode,
    type RefObject,
} from "react";

interface MaoScrollAreaContextValue {
    scrollToElement: (
        el: HTMLElement | null,
        options?: { block?: "start" | "center" | "end" | "nearest"; instant?: boolean }
    ) => void;
    scrollToTop: (instant?: boolean) => void;
    scrollBy: (deltaY: number, instant?: boolean) => void;
}

const MaoScrollAreaContext = createContext<MaoScrollAreaContextValue | null>(null);

export function useMaoScrollArea() {
    return useContext(MaoScrollAreaContext);
}

export interface MaoScrollAreaProps {
    id?: string;
    viewportRef?: RefObject<HTMLDivElement | null>;
    className?: string;
    contentClassName?: string;
    children: ReactNode;
    rootScroller?: boolean
}

function getOffsetTopRelativeTo(el: HTMLElement, ancestor: HTMLElement): number {
    let top = 0;
    let node: HTMLElement | null = el;
    while (node && node !== ancestor) {
        top += node.offsetTop;
        const parent = node.offsetParent as HTMLElement | null;
        // Bail out if offsetParent escaped past ancestor
        if (!parent || !ancestor.contains(parent)) break;
        node = parent;
    }
    return top;
}

function computeTargetScrollOffset({
    elTop,
    elHeight,
    viewportHeight,
    currentOffset,
    block,
    padTop,
    padBottom,
    maxScroll,
}: {
    elTop: number;
    elHeight: number;
    viewportHeight: number;
    currentOffset: number;
    block: "start" | "center" | "end" | "nearest";
    padTop: number;
    padBottom: number;
    maxScroll: number;
}): number {
    let targetOffset = currentOffset;
    if (block === "center") {
        targetOffset = elTop - (viewportHeight - elHeight) / 2;
    } else if (block === "start") {
        targetOffset = elTop - padTop;
    } else if (block === "end") {
        targetOffset = elTop + elHeight - (viewportHeight - padBottom);
    } else {
        const visibleTop = targetOffset + padTop;
        const visibleBottom = targetOffset + viewportHeight - padBottom;
        if (elTop < visibleTop) {
            targetOffset = elTop - padTop;
        } else if (elTop + elHeight > visibleBottom) {
            targetOffset = elTop + elHeight - (viewportHeight - padBottom);
        }
    }
    return Math.max(0, Math.min(targetOffset, maxScroll));
}

export function MaoScrollArea({
    id,
    viewportRef: externalViewportRef,
    className,
    contentClassName,
    children,
    rootScroller = false,
}: MaoScrollAreaProps) {
    const isTV = useIsWebOS();
    const internalViewportRef = useRef<HTMLDivElement>(null);
    const viewportRef = externalViewportRef ?? internalViewportRef;
    const contentRef = useRef<HTMLDivElement>(null);
    const currentOffsetRef = useRef(0);
    const metricsRef = useRef({
        viewportHeight: 0,
        maxScroll: 0,
        padTop: 0,
        padBottom: 0,
    });

    const measure = useCallback(() => {
        const viewport = viewportRef.current;
        const content = contentRef.current;
        if (!viewport || !content) return;

        const styles = getComputedStyle(viewport);
        const padTop =
            parseFloat(styles.scrollPaddingTop) || parseFloat(styles.paddingTop) || 0;
        const padBottom =
            parseFloat(styles.scrollPaddingBottom) || parseFloat(styles.paddingBottom) || 0;

        const viewportHeight = viewport.clientHeight;
        const maxScroll = Math.max(0, content.scrollHeight - viewportHeight);
        metricsRef.current = { viewportHeight, maxScroll, padTop, padBottom };
    }, []);

    const applyTvOffset = useCallback((nextOffset: number, instant = false) => {
        const content = contentRef.current;
        if (!content) return;

        const { maxScroll } = metricsRef.current;
        const clamped = Math.max(0, Math.min(nextOffset, maxScroll));

        if (Math.abs(clamped - currentOffsetRef.current) < 2 && !instant) return;
        currentOffsetRef.current = clamped;
        if (viewportRef.current) {
            viewportRef.current.dataset.scrollOffset = String(Math.round(clamped));
        }

        const targetTransition = instant
            ? "none"
            : "transform 180ms cubic-bezier(0.25, 0.46, 0.45, 0.94)";

        if (content.style.transition !== targetTransition) {
            content.style.transition = targetTransition;
            if (!instant) {
                // Force style flush so the transition actually applies on this frame
                void content.offsetHeight;
            }
        }
        content.style.transform = `translate3d(0, ${-clamped}px, 0)`;

        if (rootScroller) {
            dispatchMaoEvent("mao:root-scroll", {
                scrollTop: clamped
            })
        }
    }, [rootScroller]);

    const getDesktopScroller = useCallback(() => {
        const vp = viewportRef.current;
        if (!vp) return null;
        if (vp.matches("[data-slot='scroll-area-viewport'], [data-radix-scroll-area-viewport]")) {
            return vp;
        }
        return (
            vp.querySelector<HTMLElement>(
                "[data-slot='scroll-area-viewport'], [data-radix-scroll-area-viewport]"
            ) ?? vp
        );
    }, [viewportRef]);

    const scrollToElement = useCallback(
        (
            el: HTMLElement | null,
            options?: { block?: "start" | "center" | "end" | "nearest"; instant?: boolean }
        ) => {
            if (!el) return;

            const block = options?.block ?? "center";
            const instant = options?.instant ?? false;

            if (!isTV) {
                const scroller = getDesktopScroller();
                if (!scroller) return;

                const styles = getComputedStyle(scroller);
                const padTop =
                    parseFloat(styles.scrollPaddingTop) || parseFloat(styles.paddingTop) || 0;
                const padBottom =
                    parseFloat(styles.scrollPaddingBottom) || parseFloat(styles.paddingBottom) || 0;

                const scrollerRect = scroller.getBoundingClientRect();
                const elRect = el.getBoundingClientRect();
                const elTop = elRect.top - scrollerRect.top + scroller.scrollTop;
                const elHeight = elRect.height;
                const viewportH = scroller.clientHeight;
                const maxScroll = Math.max(0, scroller.scrollHeight - viewportH);

                const nextTop = computeTargetScrollOffset({
                    elTop,
                    elHeight,
                    viewportHeight: viewportH,
                    currentOffset: scroller.scrollTop,
                    block,
                    padTop,
                    padBottom,
                    maxScroll: maxScroll > 0 ? maxScroll : Math.max(elTop + elHeight, scroller.scrollTop),
                });
                if (Math.abs(nextTop - scroller.scrollTop) < 2) return;
                scroller.scrollTo({
                    top: nextTop,
                    behavior: instant ? "instant" : "smooth",
                });
                return;
            }

            const viewport = viewportRef.current;
            const content = contentRef.current;
            if (!viewport || !content) return;

            if (viewport.scrollTop !== 0) {
                viewport.scrollTop = 0;
            }

            if (metricsRef.current.viewportHeight === 0) {
                measure();
            }

            const { viewportHeight, maxScroll, padTop, padBottom } = metricsRef.current;
            if (viewportHeight <= 0) return;

            const elTop = getOffsetTopRelativeTo(el, content);
            const elHeight = el.offsetHeight;

            const targetOffset = computeTargetScrollOffset({
                elTop,
                elHeight,
                viewportHeight,
                currentOffset: currentOffsetRef.current,
                block,
                padTop,
                padBottom,
                maxScroll,
            });

            applyTvOffset(targetOffset, instant);
        },
        [applyTvOffset, getDesktopScroller, isTV, measure]
    );

    const scrollToTop = useCallback(
        (instant = false) => {
            if (!isTV) {
                getDesktopScroller()?.scrollTo({
                    top: 0,
                    behavior: instant ? "instant" : "smooth",
                });
                return;
            }
            applyTvOffset(0, instant);
        },
        [applyTvOffset, getDesktopScroller, isTV]
    );

    const scrollBy = useCallback(
        (deltaY: number, instant = false) => {
            if (!isTV) {
                getDesktopScroller()?.scrollBy({
                    top: deltaY,
                    behavior: instant ? "instant" : "smooth",
                });
                return;
            }
            if (metricsRef.current.viewportHeight === 0) {
                measure();
            }
            applyTvOffset(currentOffsetRef.current + deltaY, instant);
        },
        [applyTvOffset, getDesktopScroller, isTV, measure]
    );

    useEffect(() => {
        if (!isTV) return;
        const content = contentRef.current;
        if (viewportRef.current && viewportRef.current.dataset.scrollOffset === undefined) {
            viewportRef.current.dataset.scrollOffset = "0";
        }
        if (!content) return;

        content.style.transition = "transform 180ms cubic-bezier(0.25, 0.46, 0.45, 0.94)";
        content.style.transform = "translate3d(0, 0, 0)";
    }, [isTV]);

    // Restore TV transform scroll offset immediately when focus-memory restores a route
    useEffect(() => {
        if (!isTV) return;
        const viewport = viewportRef.current;
        if (!viewport) return;

        const handleRestore = (e: CustomEvent<{ top: number }>) => {
            const top = e.detail?.top;
            if (typeof top !== "number" || !Number.isFinite(top)) return;
            if (metricsRef.current.viewportHeight === 0 || metricsRef.current.maxScroll === 0) {
                measure();
            }
            applyTvOffset(top, true);
        };

        return onMaoEvent("mao:scroll-restore", handleRestore, undefined, viewport);
    }, [isTV, measure, applyTvOffset]);

    useEffect(() => {
        if (!isTV) return;
        measure();
        const viewport = viewportRef.current;
        const content = contentRef.current;
        if (!viewport || !content || typeof ResizeObserver === "undefined") return;

        const observer = new ResizeObserver(() => {
            measure();
            const { maxScroll } = metricsRef.current;
            if (currentOffsetRef.current > maxScroll) {
                applyTvOffset(maxScroll, true);
            }
        });
        observer.observe(viewport);
        observer.observe(content);

        return () => observer.disconnect();
    }, [isTV, measure, applyTvOffset]);

    useEffect(() => {
        if (!isTV) return;
        const viewport = viewportRef.current;
        if (!viewport) return;

        const handleFocusIn = (e: FocusEvent) => {
            const target = e.target;
            if (!(target instanceof HTMLElement)) return;
            // Ignore focus on the viewport itself or wrappers that manage their own scroll
            if (target === viewport || target.hasAttribute("data-mao-no-focus-scroll")) return;

            const carouselWindow = target.closest<HTMLElement>("[data-carousel-role='window']");

            const blockPreference = target.getAttribute("data-mao-scroll-preference-block") as ScrollLogicalPosition || "center"
            // const inlinePreference = target.getAttribute("data-mao-scroll-preference-inline") as ScrollLogicalPosition || "nearest"

            if (carouselWindow) {
                scrollToElement(carouselWindow, { block: "center" });
            }
            else {
                scrollToElement(target, { block: blockPreference });
            }

        };

        viewport.addEventListener("focusin", handleFocusIn);
        return () => viewport.removeEventListener("focusin", handleFocusIn);
    }, [isTV, scrollToElement]);

    // Forward desktop native scroll on rootScroller to mao:root-scroll so header/spotlight
    // listen to a single unified event instead of capturing nested scroll containers.
    useEffect(() => {
        if (isTV || !rootScroller) return;
        const scroller = getDesktopScroller();
        if (!scroller) return;

        const onScroll = () => {
            dispatchMaoEvent("mao:root-scroll", {
                scrollTop: scroller.scrollTop,
            });
        };

        scroller.addEventListener("scroll", onScroll, { passive: true });
        return () => scroller.removeEventListener("scroll", onScroll);
    }, [isTV, rootScroller, getDesktopScroller]);

    if (!isTV) {
        return (
            <MaoScrollAreaContext.Provider value={{ scrollToElement, scrollToTop, scrollBy }}>
                <ScrollArea
                    viewportRef={viewportRef}
                    id={id}
                    className={cn("relative h-full w-full", className)}
                >
                    <div className={cn("relative w-full", contentClassName)}>{children}</div>
                </ScrollArea>
            </MaoScrollAreaContext.Provider>
        );
    }

    return (
        <MaoScrollAreaContext.Provider value={{ scrollToElement, scrollToTop, scrollBy }}>
            <div
                ref={viewportRef}
                id={id}
                data-mao-scroll="true"
                onScroll={(e) => {
                    if (e.currentTarget.scrollTop !== 0) {
                        e.currentTarget.scrollTop = 0;
                    }
                }}
                className={cn("relative h-full w-full overflow-clip contain-[layout_style]", className)}
            >
                <div
                    ref={contentRef}
                    className={cn("relative w-full transform-gpu will-change-transform", contentClassName)}
                >
                    {children}
                </div>
            </div>
        </MaoScrollAreaContext.Provider>
    );
}