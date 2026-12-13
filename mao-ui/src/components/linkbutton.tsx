import { Link, type LinkComponentProps } from "@tanstack/react-router";
import { Button } from "./ui/button";
import type { ComponentPropsWithoutRef } from "react";

export function LinkButton({ref, ...props}: LinkComponentProps & ComponentPropsWithoutRef<typeof Button>){
    return <Button {...props} render={<Link ref={ref} {...props} />} nativeButton={false} />
}