interface CordovaCameraOptions {
  quality?: number;
  destinationType?: number;
  sourceType?: number;
  encodingType?: number;
  mediaType?: number;
  correctOrientation?: boolean;
}

interface Navigator {
  camera?: {
    getPicture(
      onSuccess: (imageData: string) => void,
      onError: (message: string) => void,
      options?: CordovaCameraOptions
    ): void;
  };
  connection?: {
    type: string;
  };
}

interface Window {
  cordova?: {
    platformId: string;
    file?: {
      dataDirectory?: string;
    };
  };
  PushNotification?: {
    init(options: Record<string, unknown>): {
      on(event: string, callback: (data: any) => void): void;
    };
  };
  Connection?: {
    NONE: string;
    UNKNOWN: string;
    WIFI: string;
    CELL_4G: string;
  };
}
