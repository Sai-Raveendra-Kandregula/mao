import { createContext, useContext, useState, type PropsWithChildren } from "react";

export type HeaderType = "sticky" | "floating" | "hidden"

const HeaderContext = createContext<null | {
    type: HeaderType
    setType: (t ?: HeaderType) => void
}>(null)

export function useHeaderContext(){
    const ctx = useContext(HeaderContext)
    if(!ctx){
        throw Error("useHeaderContext must be used with in HeaderProvider.")
    }

    return ctx;
}

export function HeaderProvider({children, defaultType = "sticky"} : PropsWithChildren<{
    defaultType ?: HeaderType
}>){
    const [hType, setHType] = useState<HeaderType>(defaultType)
    return <HeaderContext.Provider value={{
        type: hType,
        setType(t) {
            setHType(t || defaultType)
        },
    }}>
        {children}
    </HeaderContext.Provider>
}