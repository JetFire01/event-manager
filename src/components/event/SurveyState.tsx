"use client";

import { createContext, useContext } from "react";

// Прошёл ли участник опросник (нажал «Сохранить ответы»). null — ещё не знаем.
// Хранит layout тусовки; опросник сообщает сюда, что его заполнили, — вкладка пропадает.
export const SurveyStateContext = createContext<{ done: boolean | null; markDone: () => void }>({
  done: null,
  markDone: () => {},
});

export function useSurveyState() {
  return useContext(SurveyStateContext);
}
