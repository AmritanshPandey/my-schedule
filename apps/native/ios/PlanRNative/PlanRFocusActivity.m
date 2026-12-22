#import <React/RCTBridgeModule.h>

// Registers the Swift PlanRFocusActivity with React Native.
@interface RCT_EXTERN_MODULE(PlanRFocusActivity, NSObject)
RCT_EXTERN_METHOD(show:(NSString *)json)
RCT_EXTERN_METHOD(end)
RCT_EXTERN_METHOD(keepAwake:(BOOL)on)
@end
