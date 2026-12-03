/** Whether the device is Apple's (a Mac, an iPhone, an iPad): its shortcuts use Cmd (⌘) where others use Ctrl. */
export const isApple = (): boolean => /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
