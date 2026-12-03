import { writeOutputs } from "../../scripts/gen-tokens";

console.warn(`site tokens: ${writeOutputs(["site"]).join(", ")}`);
