#import <React/RCTBridgeModule.h>
#import <WebKit/WebKit.h>

@interface MiraBrowsingData : NSObject <RCTBridgeModule>
@end

@implementation MiraBrowsingData

RCT_EXPORT_MODULE()

- (dispatch_queue_t)methodQueue
{
  return dispatch_get_main_queue();
}

RCT_EXPORT_METHOD(clear:(BOOL)siteData
                  cache:(BOOL)cache
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(__unused RCTPromiseRejectBlock)reject)
{
  NSSet *cacheTypes = [NSSet setWithArray:@[
    WKWebsiteDataTypeMemoryCache,
    WKWebsiteDataTypeDiskCache,
    WKWebsiteDataTypeOfflineWebApplicationCache,
    WKWebsiteDataTypeFetchCache,
  ]];
  // Everything WebKit stores, so new kinds of site data are included.
  NSMutableSet *types = [[WKWebsiteDataStore allWebsiteDataTypes] mutableCopy];
  if (!siteData) [types intersectSet:cacheTypes];
  if (!cache) [types minusSet:cacheTypes];
  [WKWebsiteDataStore.defaultDataStore removeDataOfTypes:types
                                           modifiedSince:NSDate.distantPast
                                       completionHandler:^{ resolve(nil); }];
}

@end
