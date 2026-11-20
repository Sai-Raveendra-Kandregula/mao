import { useEffect } from "react";

export function useDocumentTitle(title : string){
    useEffect(() => {
        const curr = document.title
        document.title = title + " • Mao"
        return () => {
            document.title = curr;
        }
    }, [title])
}