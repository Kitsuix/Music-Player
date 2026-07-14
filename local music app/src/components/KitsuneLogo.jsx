import React from "react";
import kitsuneMark from "../../assets/kitsune-mark.png";

export function KitsuneLogo({ size = 28, variant = "outline", className = "" }) {
  return (
    <img className={`kitsune-logo ${variant === "filled" ? "filled" : ""} ${className}`.trim()} src={kitsuneMark} width={size} height={size} alt="" aria-hidden="true" />
  );
}
