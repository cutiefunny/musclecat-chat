// hooks/useUiSettings.js
import { useEffect } from 'react';
import useChatStore from '@/store/chat-store';
import { subscribeToUiSettings } from '@/lib/firebase/firebaseService';

export const useUiSettings = () => {
    const { setMessageModalActiveState, setSnowActiveState } = useChatStore();

    useEffect(() => {
        const unsubscribe = subscribeToUiSettings((settings) => {
            if (settings && typeof settings.isMessageModalActive !== 'undefined') {
                setMessageModalActiveState(settings.isMessageModalActive);
            }
            if (settings && typeof settings.isSnowActive !== 'undefined') {
                setSnowActiveState(settings.isSnowActive);
            }
        });

        return () => unsubscribe();
    }, [setMessageModalActiveState, setSnowActiveState]);
};