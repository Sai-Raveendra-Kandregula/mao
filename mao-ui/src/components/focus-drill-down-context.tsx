import { doesFocusableExist, setFocus } from "@noriginmedia/norigin-spatial-navigation";
import { createContext, useContext } from "react";

type FocusDrilldownContextT = {
    preNavigationFocusKey: string | null
    setPreNavigationFocusKey: (v: string | null) => void
}

export const FocusDrilldownContext = createContext<null | FocusDrilldownContextT>(null)

export function useFocusDrilldownContext() {
    return useContext(FocusDrilldownContext)
}

export function restoreFocusFromDrilldown({ preNavigationFocusKey, setPreNavigationFocusKey }: {
    preNavigationFocusKey: string | null
    setPreNavigationFocusKey: (v: string | null) => void
}) {
    if (preNavigationFocusKey && doesFocusableExist(preNavigationFocusKey)) {
        void setFocus(preNavigationFocusKey)
    }
    setPreNavigationFocusKey(null)
}